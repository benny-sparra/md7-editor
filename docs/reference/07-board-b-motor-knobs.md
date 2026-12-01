# 07 - Board B (FOC) motor knobs: protocol, haptic modes, telemetry

Scope: the two motorised haptic knobs M0 and M1, driven by Board B (`md7_foc`, ESP32, SimpleFOC)
and commanded by Board A (`md7_display`, UI master) over the internal UART link.

Source roots (paths are relative to the three repos that were read):

- `md7_foc/main/...` Board B firmware (`main.cpp`, `motor_control_b.cpp/.h`, `motor_cascade.cpp/.h`, `comm/uart_comm_b.cpp`, `hw/mt6701_ssi.*`, `core/pin_config_b.h`)
- `md7_protocol/include/md7_protocol.h` and `md7_uart_frame.h` (single shared copy of the wire contract)
- `md7_display/main/core/motor_table.h`, `main/comm/motor_comm.c`, `main/core/synthesizer_app.c` (Board A side)

Citations are `file:line`. Where a file name is ambiguous, `proto` = `md7_protocol.h`, `uart_b` = `comm/uart_comm_b.cpp`,
`mc` = `motor_control_b.cpp`, `main` = Board B `main.cpp`, `mcomm` = Board A `comm/motor_comm.c`.

**Important framing for an editor:** Board B exposes NO user-facing feel parameters over the wire. The only
knobs Board A can turn are: mode (6 values), detent count (1..360), signed torque %, soft limits, a target
angle/velocity, and a few one-shot actions. Every force constant (detent strength, click amplitude, damping,
spring stiffness) is a compile-time `#define` in Board B firmware. See sections 8 and 9.

---

## 1. Hardware

| Item              | Value                                                                                                                                                                                                                                    | Source                                                                              |
| ----------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------- |
| Motors            | 2x BLDC, 7 pole pairs each ("GB2205 + aluminum disc" in comments). M0 = left knob (octave/selector), M1 = right disc                                                                                                                     | `main.cpp:308,312`; `mc:94`                                                         |
| Driver            | `BLDCDriver3PWM` per motor, SimpleFOC, MCPWM group 0 (M0) / group 1 (M1). Supply set to 5 V, voltage limit 4.5 V                                                                                                                         | `main.cpp:309,313,832-848`                                                          |
| FOC mode          | Space-vector PWM, **voltage torque control only** (no current sensing: INA181 amps are NOT fitted)                                                                                                                                       | `main.cpp:858-874`; `pin_config_b.h:27-34`                                          |
| Phase pins        | M0: A=GPIO32 B=GPIO33 C=GPIO25. M1: A=GPIO26 B=GPIO27 C=GPIO14                                                                                                                                                                           | `pin_config_b.h:36-44`                                                              |
| Encoders          | 2x **MT6701QT** magnetic, SSI mode, 14-bit (16384 counts/rev, ~0.022 deg/count), 25-bit frame read as 32 bits with 6-bit CRC; invalid CRC frames are retried 3x                                                                          | `mt6701_ssi.h:23`; `mt6701_ssi.cpp:160-204`                                         |
| SSI bus           | SPI mode 2 (CPOL=1, CPHA=0), 1 MHz, half-duplex, polled. M0 on SPI2_HOST: CLK=GPIO18, DO=GPIO19, CSN=GPIO21. M1 on SPI3_HOST: CLK=GPIO5, DO=GPIO23, CSN=GPIO22                                                                           | `mt6701_ssi.cpp:104-108`; `pin_config_b.h:15-25`                                    |
| Encoder status    | 4-bit field: bit3 magnet too strong, bit2 too weak, bits1:0 reserved. Checked at boot and every 1 s (log only); also returned by `CMD_DIAG_MOTOR`                                                                                        | `mt6701_ssi.h:26-29`; `main.cpp:588-601,702-711,819-828`                            |
| Encoder fault     | 10 consecutive bad frames => `isHealthy()` false => system fault latch (motors disabled, requires reboot)                                                                                                                                | `mt6701_ssi.h:53`; `main.cpp:360-367,642-649`                                       |
| AS5600            | **Not used by Board B.** Only `I2C_ADDR_AS5600 0x36` is defined in the shared header; there is no driver, pin, or call anywhere in `md7_foc/main`. Treat as a legacy/other-board define                                                  | `proto:32` (grep of `md7_foc/main` finds no other hit)                              |
| Inter-board UART  | UART1, 460800 baud 8N1, no flow control. Board B RX=GPIO16 (from Board A TX GPIO3), TX=GPIO4 (to Board A RX GPIO46)                                                                                                                      | `uart_b:46-50`; `pin_config_b.h:10-13`; `main.cpp:932`; Board A `pin_config_a.h:34` |
| Serial console    | USB serial 115200, SimpleFOC Commander: `Z` = calibrate zero, `A` = print frame probe (dev only)                                                                                                                                         | `main.cpp:798,1004-1039`                                                            |
| Control loop      | Each motor has its own FreeRTOS task, **1 kHz** (`vTaskDelayUntil` 1 ms), priority 5, M0 pinned to core 0, M1 to core 1. Each task calls `loopFOC()`, drains its command queue (depth 32), then runs position -> velocity -> mode torque | `main.cpp:329-335,610-621,1105-1110`; `mc:86`                                       |
| UART task         | priority 4, byte-at-a-time state machine                                                                                                                                                                                                 | `uart_b:348-419,488`                                                                |
| Status telemetry  | every **5 ms (200 Hz)** from the M0 task                                                                                                                                                                                                 | `main.cpp:528-530`                                                                  |
| Velocity estimate | raw 1 kHz SimpleFOC estimate for control; the telemetry value is a 50 ms one-pole EMA                                                                                                                                                    | `mc:136-146,622-647`                                                                |

Torque scale: 1 percent of commanded torque = **0.045 V** (`mc:1078`), so +/-100 % = +/-4.5 V = the driver voltage limit.

### Frame format (shared by A, B, C)

`0xAA | LEN | CMD | DATA[0..N-1] | CHK`; `LEN = 1 + N` (CMD counted); `CHK = LEN ^ CMD ^ DATA...` (XOR). Max N = 128
(`md7_uart_frame.h:30-33`, `uart_b:373-383,394-401`). Multi-byte integers are **big-endian** (hi byte first) except
`CMD_UART_TEST` seq, which Board A sends little-endian (`mcomm:681-682`) but echoes verbatim.

### Handshake and gating (matters for any tool that talks to Board B)

1. Board B boots, aligns FOC, loads calibration, snaps both motors to zero, then sets READY (`main.cpp:1125-1134`).
2. Until READY, every command except `CMD_PING` and `CMD_MOTOR_ESTOP` is dropped silently (`uart_b:99-128`).
3. `CMD_PING (0xFF)` is answered with `CMD_PONG (0xFE)` only when READY (`uart_b:99-118`).
   A "new session" is the first PING after >2 s of silence; it arms status telemetry to start **1500 ms later** (`uart_b:103-108,437-443`).
4. Board A replays its full motor table after the first PONG (comment `uart_b:127`; `synthesizer_app.c:2470-2473` `restore_motor_runtime_state`).
   Board A treats Board B as dead if no PONG for 2 s (`mcomm:37,495-506`).
5. After the startup snap, both motors are _held at zero_ until Board A sends the first real mode command, which hands control over (`mc:1046-1053`).

Commands shorter than the table minimum are dropped with a warning; longer frames are accepted (extra bytes ignored) (`uart_b:133-138`).

---

## 2. Command reference

Direction: A>B = Board A to Board B, B>A = Board B to Board A. "Len" = bytes after CMD (payload). Board B's expected-length table is `uart_b:74-94`.

Units used: **cdeg** = centidegrees (0.01 deg), user frame angle 0..35999 mapped to 0..360 deg; **cdeg/s** = centidegrees per second.
All angles/velocities crossing the boundary are in the **user frame** (see section 7).

### 2.1 A>B commands

| Opcode | Name                     | Payload bytes                             | Units / range                                                                                | Behaviour (Board B)                                                                                                                                                                                                                                                                                                      | Cite                                                         |
| ------ | ------------------------ | ----------------------------------------- | -------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------ |
| 0x10   | `CMD_SET_MOTOR_ANGLE`    | `[motor][angle_hi][angle_lo]` (3)         | motor 0/1; angle uint16 BE cdeg (0..35999; not range-checked, wraps mod 360)                 | Absolute position hold, **shortest path**, user-frame. Spring law (section 3.2), held indefinitely until another mode/torque/velocity/clear command. Source = TRACK. On M0, arms the grab detector (section 5.2). Ignored on M0 for 500 ms after a grab ("cooldown"). Ignored while the startup zero-hold is unvalidated | `uart_b:141-148`; `mc:1156-1173`                             |
| 0x11   | `CMD_READ_MOTOR_ANGLE`   | `[motor]` (1)                             | resp: `[angle_hi][angle_lo]` cdeg, 0..35999                                                  | Reply uses the same opcode 0x11. Returns the **unclamped** published angle                                                                                                                                                                                                                                               | `uart_b:149-159`                                             |
| 0x12   | `CMD_SET_MOTOR_MODE`     | `[motor][mode]` (2)                       | mode = `motor_mode_t` 0..5 (>5 rejected)                                                     | Cancels any position/velocity/torque override, sets mode. Re-sending the current mode is the way to "release" a position hold. Deferred (not cancelled) if a startup zero-snap is still moving                                                                                                                           | `uart_b:161-167`; `mc:316-331,994-1016,1044-1066`            |
| 0x13   | `CMD_SET_MOTOR_TORQUE`   | `[motor][torque]` (2)                     | torque int8 percent, intended -100..+100; no clamp in firmware (voltage limit 4.5 V caps it) | **Persistent** open-loop voltage torque: `V = torque * 0.045`. Overrides the mode's own force law until the next mode/position/velocity/estop command. User-frame sign (positive = pushes toward increasing user angle). Cancels position and velocity                                                                   | `uart_b:168-174`; `mc:352-363,1067-1081`                     |
| 0x14   | `CMD_SET_MOTOR_DETENTS`  | `[motor][count_hi][count_lo]` (3)         | uint16 BE; valid 1..360, anything else **silently ignored**. Boot default 5 for both         | Sets detent count for DETENT / HAPTIC_CLICKS / FINE_DETENT. Takes effect immediately (read each 1 kHz tick). Also used by beat-advance and notch computation                                                                                                                                                             | `uart_b:242-247`; `mc:463-470,160`                           |
| 0x15   | `CMD_READ_BOTH_ANGLES`   | none                                      | resp: `[m0_hi][m0_lo][m1_hi][m1_lo]` cdeg                                                    | Reply opcode 0x15. Legacy polling; Board A now relies on the 200 Hz status push                                                                                                                                                                                                                                          | `uart_b:255-270`                                             |
| 0x16   | `CMD_OCTAVE_SHIFT`       | `[octave]` (1)                            | int8                                                                                         | **A>B: log only, no effect.** (B>A use is in 2.2)                                                                                                                                                                                                                                                                        | `uart_b:271-275`                                             |
| 0x18   | `CMD_CALIBRATE_ZERO`     | none                                      |                                                                                              | Spawns a one-shot task: captures the current angle of BOTH motors as the new zero, saves to NVS, then forces both to DETENT, snaps to zero and releases (section 7)                                                                                                                                                      | `uart_b:276-290`; `mc:1623-1718`                             |
| 0x19   | `CMD_SNAP_TO_ZERO`       | `[mask]` (1)                              | bit0 = M0, bit1 = M1 (0x03 both)                                                             | Position-hold to user-frame 0 deg, then on settle returns to the current mode. Settle criteria in 5.9                                                                                                                                                                                                                    | `uart_b:291-296`; `mc:1174-1189,1533-1542`                   |
| 0x1B   | `CMD_LOOPER_CASCADE`     | `[enable]` (1)                            | 0 = off, non-zero = on                                                                       | Enable: sets M0 4 detents, M1 16 detents, both DETENT, starts cascade. Disable: stops cascade, releases M1 to DETENT. Replies `CMD_LOOPER_CASCADE_ACK` (2.2)                                                                                                                                                             | `uart_b:308-327`                                             |
| 0x1D   | `CMD_MOTOR_ESTOP`        | none                                      |                                                                                              | **Latched system fault**: both motors disabled, command queues flushed, READY cleared (PONG stops, all later commands except PING/ESTOP dropped). Only a reboot clears it. Accepted even before READY                                                                                                                    | `uart_b:120-125`; `mc:286-294,1021-1024`; `main.cpp:342-349` |
| 0x1E   | `CMD_SET_MOTOR_VELOCITY` | `[motor][vel_hi][vel_lo]` (3)             | int16 BE **cdeg/s** (-32768..32767 = +/-327.67 deg/s); 0 releases                            | Closed-loop velocity (SimpleFOC PID, section 5.4). Converted to rad/s (x0.000174532925), user-sign corrected, clamped to +/-6 rad/s (never reached from int16). Active when                                                                                                                                              | v                                                            | > 0.01 rad/s. Cancels position/torque | `uart_b:175-184`; `mc:365-374,1082-1116` |
| 0x1F   | `CMD_DJ_SPIN`            | `[motor][on]` (2)                         | on 0/1                                                                                       | Board B owns the platter speed: on = **+200 deg/s (33 1/3 RPM, 3.4906585 rad/s)**, user-forward; off = velocity 0. Same ownership rules as velocity                                                                                                                                                                      | `uart_b:185-189`; `mc:391-419`                               |
| 0x20   | `CMD_DIAG_MOTOR`         | `[motor]` (1)                             | resp in 2.2                                                                                  | Factory encoder self-test; reply opcode 0x20                                                                                                                                                                                                                                                                             | `uart_b:190-222`                                             |
| 0x21   | `CMD_DIAG_MOTOR_DRIVE`   | `[motor]` (1)                             | resp in 2.2                                                                                  | Factory per-phase drive test. **Parks both FOC tasks ~1.2 s per motor** (knobs go limp, other commands should not be sent concurrently)                                                                                                                                                                                  | `uart_b:223-241`; `mc:683-847`                               |
| 0x22   | `CMD_SET_MOTOR_LIMITS`   | `[motor][lo_hi][lo_lo][hi_hi][hi_lo]` (5) | uint16 BE cdeg each. `lo >= hi` or `hi > 36000` => limits OFF                                | Soft end-stops (section 5.7). **Applied only to M1 while in DETENT mode** (see 9.3). Called directly from the UART task (not queued). Board A re-asserts periodically                                                                                                                                                    | `uart_b:248-254`; `mc:472-494`; `main.cpp:676-689`           |
| 0x4B   | `CMD_BEAT_PULSE`         | `[step][velocity]` (2)                    |                                                                                              | Looper beat sync. Only does anything while cascade is active: `beat_advance(M1)` = one detent forward (section 5.3). Header lists it under Board C->A; Board B handles it as A>B                                                                                                                                         | `uart_b:297-307`; `proto:101`                                |
| 0x50   | `CMD_UART_TEST`          | `[seq 2][payload N>=1]`                   |                                                                                              | Echoes data back as 0x51 `CMD_UART_TEST_ACK`                                                                                                                                                                                                                                                                             | `uart_b:331-337`                                             |
| 0xFF   | `CMD_PING`               | none                                      |                                                                                              | Heartbeat; reply 0xFE (see handshake)                                                                                                                                                                                                                                                                                    | `uart_b:99-118`                                              |

Not handled by Board B (no entry in its table, so "Unknown command" is logged): `CMD_SET_MOTOR_*` variants other than the above; 0x16 effect; and
all of the `0x30..0x8B` Board C range. `motor_control_haptic_pulse()` and `motor_control_cascade_nudge()` exist in the API but have **no UART opcode**.

### 2.2 B>A messages

| Opcode | Name                                     | Payload bytes                                                                                                                       | Units / semantics                                                                                                                                                                                                                            | Cite                                                           |
| ------ | ---------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------- |
| 0x17   | `CMD_MOTOR_STATUS` (unsolicited, 200 Hz) | 11 bytes, layout in section 4                                                                                                       | angles cdeg, octave int8, notches uint8, velocities int16 cdeg/s                                                                                                                                                                             | `main.cpp:575-585`                                             |
| 0x16   | `CMD_OCTAVE_SHIFT`                       | `[octave]` int8 (1)                                                                                                                 | Sent **once**, value 0, right after READY at boot. Afterwards octave is carried in the status frame                                                                                                                                          | `main.cpp:1136-1140`                                           |
| 0x1A   | `CMD_MANUAL_OVERRIDE`                    | **1-byte form** `[motor=0]` from the M0 grab detector; **2-byte form** `[motor=0][held]` from the cascade (held 1 = start, 0 = end) | Board A parses 1 byte as held=true                                                                                                                                                                                                           | `main.cpp:476-479`; `motor_cascade.cpp:44-49`; `mcomm:208-220` |
| 0x1C   | `CMD_LOOPER_CASCADE_ACK`                 | `[enable][ok]` (2). `ok` is always 1                                                                                                | echoes the requested enable                                                                                                                                                                                                                  | `uart_b:324-325`                                               |
| 0xFE   | `CMD_PONG`                               | none                                                                                                                                | reply to PING, only when READY                                                                                                                                                                                                               | `uart_b:110`                                                   |
| 0x11   | reply to `CMD_READ_MOTOR_ANGLE`          | `[angle_hi][angle_lo]`                                                                                                              | cdeg uint16                                                                                                                                                                                                                                  | `uart_b:153-158`                                               |
| 0x15   | reply to `CMD_READ_BOTH_ANGLES`          | `[m0_hi][m0_lo][m1_hi][m1_lo]`                                                                                                      | cdeg                                                                                                                                                                                                                                         | `uart_b:260-268`                                               |
| 0x20   | reply to `CMD_DIAG_MOTOR`                | 7 bytes: `[motor][field_status (low nibble)][healthy 0/1][angle_hi][angle_lo][vel_hi][vel_lo]`                                      | angle uint16 cdeg (0..35999, wrapped), vel int16 cdeg/s; Board A parses `>=8` bytes incl. CMD, and divides both by 100                                                                                                                       | `uart_b:209-220`; `mcomm:248-261`                              |
| 0x21   | reply to `CMD_DIAG_MOTOR_DRIVE`          | 8 bytes: `[motor][ok_bits][r1_hi][r1_lo][r2_hi][r2_lo][r3_hi][r3_lo]`                                                               | r1..r3 = rotor displacement in **mrad** (uint16, saturating at 65535) for three stator alignments 120 deg electrical apart; ok_bit k set when r_k >= 80 mrad. (Header comment says "mrad/s"; code computes integrated displacement in mrad.) | `uart_b:232-239`; `mc:699-847`                                 |
| 0x51   | `CMD_UART_TEST_ACK`                      | echoed `[seq][payload]`                                                                                                             |                                                                                                                                                                                                                                              | `uart_b:333`                                                   |

Drive-test constants (factory only): align 1.6 V for 200 ms, step 1.8 V for 150 ms, brake 40 ms, settle up to 600 ms (`mc:699-706`).

---

## 3. Modes (`motor_mode_t`)

Enum: `proto:258-270`. Boot default for both motors: DETENT with 5 detents (`mc:156-160`). Priority inside each 1 kHz task: (1) position hold, (2) velocity loop,
(3) e-stop/mode torque, then a haptic-pulse voltage is added (`main.cpp:411-432,652-697`).

| Val | Mode                       | Honoured by                             | What it feels like                                                                                                                                                                                 |
| --- | -------------------------- | --------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 0   | `MOTOR_MODE_DETENT`        | M0 and M1                               | Clicky selector: spring pulls toward the centre of each of N cells, damped, with a tick at each boundary crossing (ticks only for N <= 24, or fine model). The knob sits on a detent when released |
| 1   | `MOTOR_MODE_FREE_SPIN`     | M0 and M1                               | Zero commanded torque. Freely turning, no friction compensation (just the cogging/inertia of a GB2205 + disc)                                                                                      |
| 2   | `MOTOR_MODE_SPRING_RETURN` | M0 and M1                               | Springs back to the user-frame calibrated zero (0 deg) when released: a self-centring wheel (pitch-bend/mod feel)                                                                                  |
| 3   | `MOTOR_MODE_END_STOP`      | **M1 only (does something)**; M0 = free | Despite the name this is a **viscous flywheel**: damping torque `-0.8 V/(rad/s) * v`, with a 0.6 rad/s dead band (silent below). Not a hard stop; hard stops are `CMD_SET_MOTOR_LIMITS`            |
| 4   | `MOTOR_MODE_HAPTIC_CLICKS` | **M0 only**; M1 = free                  | Knob turns freely and rests wherever it is left (damping only), but ticks once per detent boundary: "click landmarks without a positioning spring"                                                 |
| 5   | `MOTOR_MODE_FINE_DETENT`   | **M0 only**; M1 = free                  | Detents using the soft "fine" spring + hysteresis + click model at any count (stiff law hunts below ~13 degree cells)                                                                              |

Cites: enum comments `proto:258-270`; mode dispatch M0 `main.cpp:393-396,416-428`; M1 `main.cpp:657-694`; SPRING_RETURN `mc:1009-1013`.

### 3.1 DETENT / FINE_DETENT / HAPTIC_CLICKS: the shared detent law

One function computes torque for all three: `compute_detent_torque()` (`main.cpp:112-248`), run in the **user frame** at 1 kHz. Style is chosen per mode:
DETENT = AUTO, FINE_DETENT = FINE, HAPTIC_CLICKS = CLICKS (`main.cpp:104-110,393-396`). M1 always uses AUTO (`main.cpp:685-688`).

Model selection (AUTO): `detents >= 80` (`FINE_DETENT_THRESHOLD`) => fine model; else stiff model. FINE/CLICKS always use the fine model (`main.cpp:154-155`).

**Stiff model (AUTO, detents < 80)**

- Spring gain `= 1.10 V / (half_cell_rad)`, capped at 72 V/rad. So the force **at the cell boundary is fixed at 1.10 V** regardless of count; stiffness near centre scales with N (`main.cpp:48-49,208-212`). Example: N=5 (72 deg cells) gives 1.75 V/rad; N=24 (15 deg cells) gives 8.4 V/rad.
- Spring tapers (raised-cosine) to zero over the outer half of each cell (`DETENT_SADDLE_START` 0.5) so the knob can be pushed over the "hill" and does not stall on the boundary (`main.cpp:51,227-238`).
- Damping `0.05 V per rad/s` (`KNOB_DAMPING`) (`main.cpp:52,240`).
- Click pulse: only when `detents <= 24` AND |v| >= 0.12 rad/s on a region change: `0.90 V` for `8 ms` opposite to motion (`COARSE_CLICK_V/US/MIN_VEL`) (`main.cpp:69-71,191-197`).
- Output clamp +/-1.50 V (`DETENT_OUTPUT_MAX_V`) (`main.cpp:50,245-246`).
- Detent index uses plain `round(angle/step)`, centred on user-frame 0 deg; wrap handled for even/odd counts (`main.cpp:123-135`).

**Fine model (detents >= 80, or FINE_DETENT / HAPTIC_CLICKS at any N)**

- Soft spring gain: **2.45 V/rad** for N < 200, **3.20 V/rad** for N >= 200 (`FINE_101_GAIN_V_RAD`, `FINE_360_GAIN_V_RAD`, switch at `FINE_GAIN_MAX_DETENTS`=200) (`main.cpp:60-64,208-212`).
- Hysteresis: a region only flips after passing 0.5 + 0.20 of a step (`FINE_101_HYSTERESIS`/`FINE_360_HYSTERESIS`). N == 360 adds a larger reverse-direction hysteresis 0.70 step (`main.cpp:62,65-66,162-169`).
- Click on region change when |v| >= 0.12 rad/s: N <= 101 => 1.20 V for 8 ms; N > 101 => 0.60 V for 3 ms (`main.cpp:63,67-68,183-190`).
- Same 0.05 damping, same taper, same 1.5 V clamp.
- HAPTIC_CLICKS (style CLICKS) = fine model with **spring removed**: torque is only `-0.05*v` plus the click pulse (`main.cpp:214-225`).

Detent count limits: **1..360** at the wire (`mc:465`). Board A's table uses `uint8_t` (max 255) (`motor_table.h:36`), so only the MIDI page / sequencer code that calls
`motor_comm_set_detents` directly can exceed 255. **Status notch is a uint8**, so notches above 255 wrap (a 360-detent knob cannot be reported correctly in `CMD_MOTOR_STATUS`).

Practical stability bounds noted by the firmware authors: stiff law is "rock steady up to 72 detents, wobble from 80" (`main.cpp:53-58`); a 36-detent knob in stiff mode hunts ~6.5 deg p-p, hence `FINE_DETENT` exists (`main.cpp:151-153`).

### 3.2 SPRING_RETURN

`apply_mode_owned()` arms a position hold (source `SPRING_RETURN`) to user-frame 0 deg, duration unlimited (`mc:1009-1013`). Uses the **spring position law**:
`V = 2.45 V/rad * error - 0.05 V/(rad/s) * v`, clamped to +/-1.40 V, output slew-limited to 50 V/s when increasing (`POSITION_SPRING_KP_V_RAD`, `POSITION_SPRING_DAMPING_V_RAD_S`,
`POSITION_OUTPUT_LIMIT_V`, `POSITION_OUTPUT_RAMP_UP_V_S`) (`mc:98-106,1434-1441,1467-1484`). Error is wrapped to +/-pi so the wheel returns by the short way. The spring centre is the calibrated zero (0 deg) and cannot be moved by the host
except by `CMD_CALIBRATE_ZERO`. No wire parameter for strength.

### 3.3 FREE_SPIN

Torque 0 (M0: `main.cpp:416-418`; M1: `main.cpp:658-659`). Combine with `CMD_SET_MOTOR_TORQUE` for a constant push, or `CMD_SET_MOTOR_VELOCITY` / `CMD_DJ_SPIN` for a driven spin.

### 3.4 END_STOP

M1: viscous damping with dead band (`DISC_DAMPING` 0.8, `DISC_DEADBAND` 0.6 rad/s) (`main.cpp:615-616,690-694`). M0: falls through with zero torque (`main.cpp:416-428` has no END_STOP branch). Board A's table never uses it (`motor_table.h`).

---

## 4. Status / telemetry: `CMD_MOTOR_STATUS` (0x17), B>A

Sent unsolicited by the M0 task every **5 ms** while `uart_comm_b_status_enabled()` (READY and >= 1.5 s after the first ping of a session) (`main.cpp:528-530,583-585`; `uart_b:437-443`).
Board A's header comment in `mcomm:433` ("every ~20ms") is stale.

Payload (after CMD, 11 bytes):

| Byte | Field         | Type            | Notes                                                                                                |
| ---- | ------------- | --------------- | ---------------------------------------------------------------------------------------------------- |
| 0-1  | `m0_angle`    | uint16 BE cdeg  | user frame 0..35999 (`m0_deg*100`, truncated)                                                        |
| 2-3  | `m1_angle`    | uint16 BE cdeg  | user frame; **clamped to the soft-limit end** if M1 is past its limit (`motor_control_limits_clamp`) |
| 4    | `octave`      | int8            | M0 region index (see 5.1)                                                                            |
| 5    | `m0_notch`    | uint8           | detent index 0..detents-1 with hysteresis, notch 0 centred on 0 deg                                  |
| 6    | `m1_notch`    | uint8           | same for M1; passes through the cascade hook                                                         |
| 7-8  | `m0_velocity` | int16 BE cdeg/s | user-frame sign, 50 ms smoothed, saturated at +/-32767 (**+/-327.67 deg/s cap**)                     |
| 9-10 | `m1_velocity` | int16 BE cdeg/s | as above                                                                                             |

Cite: `main.cpp:536-585`. Board A decodes: needs >=8 bytes (incl. CMD) for angles/notches/octave, >=12 for velocities, divides cdeg by 100 (`mcomm:221-244`).
Notch hysteresis: margin = 8 % of a step (20 % at >= 80 detents), max 2 deg (`main.cpp:250-279`).

The status frame is the _only_ way Board A learns knob position/detent in normal operation; `CMD_READ_*` are legacy.

---

## 5. Behaviour details

### 5.1 Octave shift (M0)

Intended for Free Play (`track_octave=true`). The octave value is simply the M0 detent region index `raw` (signed, centre region 0). It is only updated (80 ms debounce, `main.cpp:506-522`) when ALL of: mode == DETENT, `detents <= 24`,
no position hold active, M0 not octave-frozen (auto-tracking), and cascade inactive (`main.cpp:501-505`). With the table's 5 detents this yields raw -2..+2 (72 deg cells, `main.cpp:318-328` comment shows the intended -1..+3 octave mapping; the code sends `raw`).
It is part of every status frame (byte 4). A one-shot `CMD_OCTAVE_SHIFT` with 0 is sent at boot only (`main.cpp:1136-1140`). A>B `CMD_OCTAVE_SHIFT` is ignored.
Board A decides the final musical octave (`synth_state_poll_octave`, `synthesizer_app.c:2481-2486`).

### 5.2 Manual override (grab detection)

M0 only, and only while a **TRACK** position is active, i.e. Board A drove M0 with `CMD_SET_MOTOR_ANGLE` (`mc:951-958,1504-1508`). Free Play uses this to auto-position M0 onto the played note.

Algorithm (`main.cpp:435-493`): after each new target a 250 ms settle window (`M0_AUTO_SETTLE_MS`) is ignored; then the circular error to target is sampled each ms.
If error <= 8 deg (`M0_AUTO_ERR_THRESHOLD_DEG`) or is decreasing it is normal travel; if it stays non-decreasing for > 50 consecutive samples (`M0_AUTO_ERR_TIMEOUT_MS`) the user has grabbed the knob.
Result: M0 falls back to DETENT (preserving cooldown), `s_m0_override_ts` set, `CMD_MANUAL_OVERRIDE [0]` sent to Board A. For the next **500 ms** (`M0_OVERRIDE_COOLDOWN_US`, `mc:1161-1167`) further `SET_MOTOR_ANGLE` to M0 are ignored.
M1 has no grab detector (but M1 TRACK holds are still released by any mode command).

### 5.3 Cascade (Drum Looper)

`CMD_LOOPER_CASCADE 1` (`uart_b:308-327`): M0 = 4 detents ("block/bar head"), M1 = 16 detents ("step"), both DETENT. `motor_cascade_update()` runs inside the 5 ms status tick (`main.cpp:555-559`).

- M1 is the authority: every M1 notch change drives M0 to notch `m1_notch % 4` via `SET_ANGLE` (rigid link, absolute not edge counting) (`motor_cascade.cpp:241-269`).
- Hand-turning M0 ("scrub") moves M1 exactly one detent in that direction per M0 notch change, accumulating up to +/-8 steps, with a 1.2 s timeout (`motor_cascade.cpp:53-65,152-176`).
- **Hold detection**: if a commanded M0 step has not landed within 0.8 s (`HOLD_DETECT_US`) the hand is on the knob: sends `CMD_MANUAL_OVERRIDE [0][1]`, keeps re-pushing every 0.4 s, gives up after 15 s; sends `[0][0]` when it lets go (`motor_cascade.cpp:33-49,178-219`).
- `CMD_BEAT_PULSE` (0x4B) calls `beat_advance(M1)`: SET_ANGLE one cell ahead of the nearest centre, plus a 25 % x 4.5 V (1.125 V) 15 ms stiction kick, then a timed 300 ms release back to detent (`mc:1770-1804`; `uart_b:297-307`). Ignored while M0 is held.
- While cascade is active, octave tracking is disabled (`main.cpp:504`).

### 5.4 DJ spin (turntable)

Board A signals deck transport; Board B owns speed and loop (`mcomm:398-404`).
Velocity loop constants (`mc:108-146`): output limit 2.0 V, P 0.45, I 0.20, D 0, output ramp 1000 V/s, LPF Tf 0.01 s. Nominal platter speed 200 deg/s.
Learned hold voltage: after 0.5 s settled at nominal speed the applied q-voltage is remembered and used to pre-charge the integrator on the next start (`mc:396-405,1102-1106,1293-1303`).
Hand handling: PID is reset when a hold ends or a fast-forward overrun ends, to avoid windup (`mc:1255-1291`).
Gains can be changed only via the dev-only `motor_control_set_velocity_gains()` (no opcode). Turntable mode (Board A): M0 = pitch knob (101 detents, centre notch 50), M1 = platter (FREE_SPIN, velocity-driven while playing; DETENT with N=file count while browsing files) (`motor_table.h:143-157`; `mode_dj_mixer.c:38-47,572-587`).

### 5.5 E-stop and faults

`CMD_MOTOR_ESTOP` and any encoder-unhealthy event both call `motor_control_latch_fault()` => system fault flag: tasks call `motorN.disable()`, queues are flushed, `uart_comm_b_set_ready(false)` (no PONG, no status) until reboot (`mc:286-294,1021-1024`; `main.cpp:342-349,360-367`).
A per-motor non-latching "estopped" state (`MOTOR_CMD_ESTOP`, zero torque until the next mode command) exists in the API (`motor_control_estop`, `mc:1719-1726`) but is only used internally (startup zero-snap failure, `main.cpp:1125-1129`) - not reachable by an opcode.

### 5.6 Torque, haptic pulse

Persistent commanded torque: 0.045 V per percent (`mc:1078`). One-shot haptic pulse: same scale, `strength*0.045 V`, 15 ms (haptic) / 50 ms (cascade nudge); both are API-only (no opcode) (`mc:427-458,1140-1145`).
Pulses are summed on top of mode torque on both motors (`main.cpp:429,695`).

### 5.7 Soft limits (`CMD_SET_MOTOR_LIMITS`)

Law: outside [lo, hi] torque = `45 V/rad * (limit - pos) - 1.2 V/(rad/s) * v`, clamped to +/-3.0 V (`LIMIT_KP_V_RAD`, `LIMIT_KD_V_RAD_S`, `LIMIT_MAX_V`) (`mc:199-208,570-576`). Position is tracked unwrapped so the 0/360 seam is unambiguous; re-based after commanded moves (`mc:520-577`).
Inside the limits the normal detent law applies. The status frame reports the limit value instead of an overshoot (`main.cpp:541-544`). Board A uses it for the nav-mode M1 volume knob: lo=0, hi=35700 cdeg (357 deg) (`synthesizer_app.c:289-290,311-313`).
Only evaluated by the M1 task in DETENT mode (`main.cpp:676-689`); M0 accepts the command but ignores it.

### 5.8 Velocity target limits

`VELOCITY_TARGET_LIMIT_RAD_S` 6.0 rad/s (~344 deg/s) (`mc:108,370-372`).

### 5.9 Zero snap

`CMD_SNAP_TO_ZERO` holds to user-frame 0 using the spring position law. Settled when |err| <= 2 deg and |v| <= 0.5 rad/s for 200 ms (exit hysteresis 3 deg / 0.75 rad/s); timeout 5 s (accepted anyway if still within the exit band) (`mc:87-92,1322-1402`).
On settle it re-applies the current mode (`apply_mode_owned`). Board A uses it when `snap_on_enter` is true for a mode (`synthesizer_app.c:2160-2229`).

---

## 6. Board A's knob configuration table (`motor_table.h`)

Master table `s_motor_table[SYNTH_MODE_COUNT]`, indexed by `synth_mode_t`: FREE_PLAY, CHORD, LOOPER, BEAT_SAMPLER, SEQUENCER, DJ_MIXER ("Turntable"), MIDI, SETTINGS (`motor_table.h:54-189`; enum `synthesizer_app.h:41-49`).
Each slot: `{label, role, detents, snap_on_enter}`; each mode also has `track_octave`, `on_angles`, `on_notches` callbacks.
`apply_motor_table()` (`synthesizer_app.c:2025-2064`) converts a role to a Board B mode and sends `CMD_SET_MOTOR_MODE`, plus `CMD_SET_MOTOR_DETENTS` only for DETENT:

| Role (`motor_role_t`)                       | Board B mode sent          | Detents sent   |
| ------------------------------------------- | -------------------------- | -------------- |
| `MOTOR_ROLE_NONE`                           | FREE_SPIN (default branch) | no             |
| `MOTOR_ROLE_DETENT_SELECTOR`                | DETENT                     | `slot.detents` |
| `MOTOR_ROLE_SPRING_MOD`                     | SPRING_RETURN              | no             |
| `MOTOR_ROLE_SPLIT_FX_MOD` (unused in table) | SPRING_RETURN              | no             |
| `MOTOR_ROLE_FREE_SPIN`                      | FREE_SPIN                  | no             |

Table (every entry; `snap` = `snap_on_enter`):

| Mode                          | track_octave | on_angles               | on_notches                  | M0 label / role / detents / snap                                                                                       | M1 label / role / detents / snap                                                                         | Cite                  |
| ----------------------------- | ------------ | ----------------------- | --------------------------- | ---------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------- | --------------------- |
| FREE_PLAY "Free Play"         | yes          | `mode_freeplay_angles`  | `mode_freeplay_notches`     | Octave / DETENT_SELECTOR / 5 / no                                                                                      | Mod / SPRING_MOD / 0 / no                                                                                | `motor_table.h:56-70` |
| CHORD "Chord"                 | no           | `mode_chord_angles`     | `mode_chord_notches`        | Quality / DETENT_SELECTOR / **12** (= `CH_TYPE_COUNT`) / **yes**                                                       | Play / SPRING_MOD / 0 / no (left=arp, right=strum)                                                       | `:72-88`              |
| LOOPER "Looper"               | no           | NULL                    | `looper_update_notches`     | Block / DETENT_SELECTOR / 4 / no                                                                                       | Step / DETENT_SELECTOR / 16 / no                                                                         | `:90-101`             |
| BEAT_SAMPLER "Beat & Sampler" | no           | NULL                    | `mode_beat_sampler_notches` | Key / DETENT_SELECTOR / **13** (= `BS_KEY_COUNT`) / **yes**                                                            | Octave / DETENT_SELECTOR / 5 / no                                                                        | `:103-118`            |
| SEQUENCER "Sequencer"         | no           | NULL                    | `seq_update_notches`        | Track/FX / DETENT_SELECTOR / 24 (placeholder; runtime-replaced: 8/rev left half = tracks, 24/rev right half = FX) / no | Track Head / DETENT_SELECTOR / 60 (placeholder; runtime = step count, cap 255; value popups use 60) / no | `:120-141`            |
| DJ_MIXER "Turntable"          | no           | `dj_mode_update_angles` | `dj_mode_handle_notches`    | Pitch / DETENT_SELECTOR / **101** (centre 0 %, +/-50 %) / no                                                           | Platter / FREE_SPIN / 0 / no                                                                             | `:143-157`            |
| MIDI "MIDI / USB"             | no           | NULL                    | NULL                        | M0 knob / FREE_SPIN / 0 / no (user-chosen law applied on enter)                                                        | M1 knob / FREE_SPIN / 0 / no (same)                                                                      | `:159-173`            |
| SETTINGS "Settings"           | no           | NULL                    | `mode_settings_notches`     | Menu / DETENT_SELECTOR / 5 (= `SETTINGS_ITEM_COUNT`) / **yes**                                                         | Value / DETENT_SELECTOR / 101 (0-100 %) / **yes**                                                        | `:174-188`            |

Hard-coded overrides inside modes (Board A, not in the table): Free Play M1 can be DETENT with `FP_STRUM_DETENTS` = 20 (strummer) or FREE_SPIN (arp tempo) or SPRING_RETURN (mod roles) (`mode_freeplay.c:129,1195-1215`);
Free Play M0 uses 5 detents (`:1578-1579`); SFX browser: M0 = **FINE_DETENT, 36 detents** (`SFX_M0_CLICK_DETENTS`), M1 = DETENT 101 (`mode_sfx.c:98-99,214-215`; `mode_sfx.h:17`);
Beat&Sampler overlays use FREE_SPIN on both, M0 DETENT 1 or kept-slot count, M1 DETENT 101 (`mode_beat_sampler.c:718-719,884-886,1003-1004,1735`);
nav overlay uses M1 as volume knob with limits 0..35700 cdeg (`synthesizer_app.c:289-313`).

### 6.1 MIDI page: the only user-configurable knob feel on the device (Board A)

The MIDI/USB page lets the _user_ pick a "law" per knob, saved to Board A NVS namespace `md7midi`, keys `m0m` / `m1m` (u8), and replays them on entering the mode (`mode_midi.c:34-41,142-152,169-199`; `ui_midi_page.h:26-34`):

| `midi_motor_law_t`      | Value       | Board B commands sent          | UI label        |
| ----------------------- | ----------- | ------------------------------ | --------------- |
| `MIDI_MOTOR_DETENT_101` | 0 (default) | MODE=DETENT, DETENTS=101       | "Detents 101"   |
| `MIDI_MOTOR_DETENT_9`   | 1           | MODE=DETENT, DETENTS=9         | "Detents 9"     |
| `MIDI_MOTOR_FREE`       | 2           | MODE=FREE_SPIN                 | "Free spin"     |
| `MIDI_MOTOR_SPRING`     | 3           | MODE=SPRING_RETURN             | "Spring return" |
| `MIDI_MOTOR_CLICKS_24`  | 4           | MODE=HAPTIC_CLICKS, DETENTS=24 | "Clicks 24"     |

Also stored: `m0p` / `m1p` = what the knob sends to the PC: OFF(0), WHEEL (vertical scroll), SCROLL_X, POINTER (mouse X), CC_VOL (MIDI CC 7) (`ui_midi_page.h:36-43`). That is the clearest existing "haptic feel per mapping" precedent.

---

## 7. Persistence and calibration

### Board B NVS (`nvs_flash_init` at `main.cpp:791-796`, erased and re-inited on corruption)

| Namespace   | Key                      | Type / layout                                                                                                                   | Written                                  | Read                                                  | Cite                                                          |
| ----------- | ------------------------ | ------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------- | ----------------------------------------------------- | ------------------------------------------------------------- |
| `motor_cal` | `offsets_v2`             | blob `motor_calibration_blob_t` = `{uint32 version=1; float offset[2]}` (12 bytes; radians, 0..2pi, FOC-frame offset per motor) | `motor_control_calibrate_zero()`         | boot                                                  | `motor_control_b.h:14-21`; `mc:1658-1664`; `main.cpp:943-955` |
| `motor_cal` | `offset_m0`, `offset_m1` | int32 holding a float bit-pattern (legacy)                                                                                      | never                                    | boot-time migration path only if the blob is missing  | `main.cpp:956-962`                                            |
| `motor_cal` | `sensor_m0`, `sensor_m1` | int32 float bit-pattern (legacy raw sensor offsets)                                                                             | never (current save does not write them) | boot if present, else recomputed from the live sensor | `main.cpp:963-971`                                            |

Nothing else is persisted on Board B: **no detent counts, modes, limits or tuning**. Board A is the source of truth and replays everything after every PONG/reboot (`synthesizer_app.c:2470-2473`).
Without NVS calibration the power-on pose becomes zero for that boot (`main.cpp:978-987`) - so unpowered/first boot zero is arbitrary until `CMD_CALIBRATE_ZERO` (Settings > calibrate, `settings_is_calibrating`) is run.

### Calibration procedure (`CMD_CALIBRATE_ZERO` / serial `Z`)

1. Reject if a fault is latched. 2. Each motor task captures its current angle (`wrap2pi(user_sign * shaft_angle)`) and notifies (`mc:1233-1242`).
2. Save blob to NVS; on success bump a commit generation; both tasks adopt the new offset and re-publish (`mc:1026-1038,1671-1688`).
3. Both motors forced to DETENT, snapped to zero (synchronous snap), then the hold is released (`mc:1693-1717`). Any failure after commit latches a fault.
   **The user must therefore place both knobs at their zero detent before calling it**; it calibrates both at once. 0 deg of the user frame = this captured position.

### User-frame / wiring compensation

Phase-wire swaps flip SimpleFOC `sensor_direction`; Board B compensates so that everything crossing the board boundary (angles, velocity sign, torque sign, delta moves) is in a fixed "user frame"
(`u = sign*phi - offset`; reference direction `MOTOR_USER_DIR = {-1, -1}`) (`mc:237-271`). Editor can assume user-frame semantics regardless of build.

---

## 8. Constants an editor _could_ expose (all currently compile-time)

| Constant                                                                                         | Value                                           | Where                     | Effect                                                         | Notes                                                                 |
| ------------------------------------------------------------------------------------------------ | ----------------------------------------------- | ------------------------- | -------------------------------------------------------------- | --------------------------------------------------------------------- |
| `DETENT_PEAK_V`                                                                                  | 1.10 V                                          | `main.cpp:48`             | Stiff-detent spring force at cell boundary ("detent strength") | stiff model only (< 80 detents, AUTO)                                 |
| `DETENT_GAIN_MAX`                                                                                | 72 V/rad                                        | `main.cpp:49`             | caps stiffness at high counts                                  |                                                                       |
| `DETENT_OUTPUT_MAX_V`                                                                            | 1.50 V                                          | `main.cpp:50`             | detent torque clamp                                            | headroom for haptic pulses                                            |
| `DETENT_SADDLE_START`                                                                            | 0.50                                            | `main.cpp:51`             | where the spring begins to taper (fraction of half-cell)       | affects how "peaked" the detent feels                                 |
| `KNOB_DAMPING`                                                                                   | 0.05 V/(rad/s)                                  | `main.cpp:52`             | damping in all detent/click laws                               |                                                                       |
| `COARSE_CLICK_V / _US / _MIN_VEL`                                                                | 0.90 V / 8 ms / 0.12 rad/s                      | `main.cpp:69-71`          | **click amplitude/length** for N <= 24 (stiff)                 | direction opposes motion                                              |
| `FINE_101_GAIN_V_RAD`                                                                            | 2.45 V/rad                                      | `main.cpp:61`             | spring stiffness, fine model N < 200                           | same as SPRING position kp                                            |
| `FINE_360_GAIN_V_RAD`                                                                            | 3.20 V/rad                                      | `main.cpp:64`             | fine model N >= 200                                            |                                                                       |
| `FINE_101_HYSTERESIS` / `FINE_360_HYSTERESIS` / `FINE_360_REVERSE_HYSTERESIS`                    | 0.20 / 0.20 / 0.70 step                         | `main.cpp:62,65,66`       | stickiness of cell hand-over                                   |                                                                       |
| `FINE_101_CLICK_V` / `FINE_360_CLICK_V` / `FINE_360_CLICK_US`                                    | 1.20 V (8 ms) / 0.60 V / 3 ms                   | `main.cpp:63,67,68`       | click amplitude, fine model                                    |                                                                       |
| `FINE_DETENT_THRESHOLD`                                                                          | 80                                              | `main.cpp:59`             | count at which AUTO switches to the fine model                 |                                                                       |
| `POSITION_SPRING_KP_V_RAD`                                                                       | 2.45 V/rad                                      | `mc:105`                  | SPRING_RETURN / SET_ANGLE / SNAP stiffness                     | **"spring strength"**                                                 |
| `POSITION_SPRING_DAMPING_V_RAD_S`                                                                | 0.05                                            | `mc:106`                  | position-law damping                                           |                                                                       |
| `POSITION_OUTPUT_LIMIT_V`                                                                        | 1.40 V                                          | `mc:103`                  | max spring torque in position holds                            | caps spring strength                                                  |
| `POSITION_OUTPUT_RAMP_UP_V_S`                                                                    | 50 V/s                                          | `mc:104`                  | torque slew                                                    |                                                                       |
| `LIMIT_KP_V_RAD` / `LIMIT_KD_V_RAD_S` / `LIMIT_MAX_V`                                            | 45 / 1.2 / 3.0                                  | `mc:202-207`              | soft-wall stiffness                                            | wall must beat the 1.1 V detent peak                                  |
| `DISC_DAMPING` / `DISC_DEADBAND`                                                                 | 0.8 V/(rad/s) / 0.6 rad/s                       | `main.cpp:615-616`        | END_STOP (M1 flywheel friction)                                |                                                                       |
| `DJ_PLATTER_SPEED_RAD_S`                                                                         | 3.4906585 (200 deg/s)                           | `mc:394`                  | platter nominal speed                                          | Board A scrub maths assumes the same                                  |
| `VELOCITY_PID_P/I/D`, `VELOCITY_OUTPUT_LIMIT_V`, `VELOCITY_OUTPUT_RAMP_V_S`, `VELOCITY_LPF_TF_S` | 0.45 / 0.20 / 0 / 2.0 V / 1000 V/s / 0.01 s     | `mc:113-127`              | velocity loop                                                  | dev API `motor_control_set_velocity_gains` only                       |
| Torque scale                                                                                     | 0.045 V per %                                   | `mc:1078,1142`            | `SET_MOTOR_TORQUE`/pulse                                       | gives 4.5 V max                                                       |
| Driver supply / limit                                                                            | 5 V / 4.5 V                                     | `main.cpp:832-848`        | absolute force ceiling                                         | Kconfig `SUPPLY_VOLTAGE_MV` (12000) is **not referenced** by the code |
| Grab detector                                                                                    | 8 deg / 50 ms / 250 ms settle / 500 ms cooldown | `main.cpp:290-293`        | Free Play override sensitivity                                 |                                                                       |
| `HOLD_DETECT_US` etc.                                                                            | 0.8 s / 0.4 s / 15 s                            | `motor_cascade.cpp:33-35` | cascade hand-hold                                              |                                                                       |

Wire-adjustable "feel" today: mode (6), detent count (1..360), torque %, velocity, angle, soft limits.

---

## 9. Editor relevance

### 9.1 What an editor can sensibly configure (needs no new Board B firmware)

All of these are Board A decisions that already map to existing opcodes, so they can be stored in a patch/mapping and replayed:

1. **Per mode / per knob role**: `mode` in {DETENT, FREE_SPIN, SPRING_RETURN, HAPTIC_CLICKS, FINE_DETENT} (+ END_STOP for M1 only), and `detents` 1..360. This is exactly the MIDI page's "law" concept generalised (currently 5 presets: detent 101, detent 9, free, spring, clicks 24).
2. **Haptic feel per parameter mapping** (e.g. "cutoff = 101-detent absolute knob; pan = spring return; sample browse = 24 clicks free-rest"). Suggested editor model: `{ motor: 0|1, mode, detents, limits?: [lo_cdeg, hi_cdeg] }` per mapped parameter, applied on mode entry the way `apply_motor_table()` does.
3. **Detent count to match a parameter's value range** (steps/enum size). Cap at 255 for table-driven entries (uint8) and at 255 for anything read back through `m*_notch`; use 101 for percent knobs.
4. **Soft limits** (M1, DETENT only): a travel range in cdeg, e.g. to give a 0..357 deg parameter a hard end. Useful for non-wrapping parameters; M0 cannot do this today.
5. **Snap-to-zero-on-enter** (`snap_on_enter`) and `track_octave` per mode.
6. **Persistent constant torque** (e.g. a gentle bias push) via `SET_MOTOR_TORQUE` - exposed but not used by Board A modes.
7. **Mode/role bindings that already live in Board A NVS** (`md7midi` `m0m/m1m/m0p/m1p`).

### 9.2 What is fixed (needs Board B firmware change to expose)

- Detent strength, click amplitude/duration, spring stiffness, damping, saddle shape, hysteresis, torque caps: **all compile-time constants** (section 8). An editor could not offer a "strength" slider without a new opcode (e.g. a `CMD_SET_MOTOR_HAPTICS` carrying peak_V, click_V, damping, spring_kp), which also suggests a new NVS namespace on Board B or continued replay from Board A.
- Platter speed 200 deg/s, velocity-loop gains, grab thresholds, cascade ratios (4:16).
- E-stop is not recoverable without reboot (do not offer "undo").
- Calibration is device-global and needs both knobs at zero.

### 9.3 Gotchas and discrepancies found while reading (worth surfacing in the editor)

1. **`HAPTIC_CLICKS` and `FINE_DETENT` only work on M0.** The M1 task only handles `DETENT` and `END_STOP`; for any other mode (including HAPTIC_CLICKS, FINE_DETENT) M1 gets **zero torque (free spin)** (`main.cpp:657-694`). The MIDI page lets the user pick "Clicks 24" for M1 (`mode_midi.c:186-189`) which therefore behaves as free spin on hardware. Also M1 DETENT uses `DETENT_STYLE_AUTO` only, so a 24-detent M1 has the stiff model (and 36-detent M1 would hunt, per `main.cpp:151-153`).
2. **`END_STOP` is not an end stop** and is a no-op on M0 (section 3.4); real end-stops are `CMD_SET_MOTOR_LIMITS`, M1 DETENT only.
3. **Soft limits** are ignored on M0 and on M1 in modes other than DETENT. They are dropped when `hi > 36000` or `lo >= hi`.
4. **`motor_control_set_detents` silently ignores** counts outside 1..360 (no NACK) (`mc:465`).
5. **Status velocity saturates at +/-327.67 deg/s** (int16 cdeg/s); platter overspeed above that reads as pinned. Notch is uint8: counts > 255 wrap.
6. **Header says torque -100..+100** but firmware does not clamp int8 (`mc:1078`); 127 would request 5.7 V and rely on the 4.5 V driver limit.
7. **Header comment on `CMD_DIAG_MOTOR_DRIVE` says mrad/s**; the firmware computes rotor displacement in mrad (`mc:753-799`).
8. **`CMD_MANUAL_OVERRIDE` has two payload forms** (1-byte "grabbed", 2-byte "held edge"); Board A parses both (`mcomm:208-220`).
9. File header comments in `main.cpp` still say 115200 baud for the link; the code uses **460800** (`main.cpp:15` vs `:932`).
10. `CMD_BEAT_PULSE (0x4B)` is documented in the protocol header as Board C->A; Board B uses it as A>B. Both senders/receivers should be checked when documenting that opcode.
11. `MOTOR_MODE_*` values above 5 are rejected at both the UART handler and `motor_control_set_mode` (`mc:322`); the UART handler casts blindly then relies on this check.
12. Board B's M0 reads user-frame angle directly in the status tick while M1 comes from the published value; both are user-frame cdeg, difference only matters in sub-millisecond timing (`main.cpp:538-540`).

### 9.4 Suggested editor data model (non-binding)

```
knobFeel: {
  motor: 0 | 1,
  mode: "detent" | "free" | "spring" | "end_stop(M1 only)" | "clicks(M0 only)" | "fine_detent(M0 only)",
  detents?: 1..360,            // detent/clicks/fine only; table-driven entries <= 255
  limitsCdeg?: [lo, hi],       // M1 + detent only; hi <= 36000, lo < hi
  snapOnEnter?: boolean,
  torquePct?: -100..100        // optional persistent push
}
```

Validation rules to encode: motor-mode compatibility matrix (section 3 table), count range, uint8 notch limit (255), limits only valid for M1 DETENT, and the fact that mode changes always re-latch the knob to a mode-owned state (releasing any held position).
