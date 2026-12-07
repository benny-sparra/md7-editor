# 02 — External interfaces (MIDI, HID, USB, serial console)

This is the most important doc for editor design. **Summary: as of the commits cloned on
2026-12-01, the MD-7 has no way for a computer to read or write its sound parameters over
MIDI.** Its MIDI is output-only: note on/off, a CC1 that mirrors velocity, and CC123.
It accepts no MIDI input, has no SysEx, and has no CC→parameter map. A browser editor
needs one of the following:

1. new firmware that adds MIDI-in/SysEx handling on Board C (the USB/BLE endpoint), or
2. use of Board A's USB serial console. It exists today but only for debug and test.

See `09-editor-feasibility.md` for options.

> **Since then (2026-12-07):** CC7 and the fixed USB serial are fixed on the sound engine's
> `main`, and MIDI input with a Device Inquiry reply is in review
> ([#4](https://github.com/moriarty486/md7_sound_engine_amy/pull/4)). None of it is released yet.
> This page still describes `a169f97`; see [`../upstream/firmware-progress.md`](../upstream/firmware-progress.md).

Repo paths below are relative to each repo root (`md7_sound_engine_amy` = Board C,
`md7_display` = Board A).

---

## 1. USB-MIDI device (Board C, USB-C _Data_ port)

Source: `md7_sound_engine_amy/main/usb_midi_dev.c`

| Field                       | Value                                                                                                                                                                                 |
| --------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Stack                       | TinyUSB (esp_tinyusb), full-speed                                                                                                                                                     |
| VID / PID                   | `0x303A` (Espressif) / `0x4D37` ("M7") — `usb_midi_dev.c:59-60`                                                                                                                       |
| bcdDevice                   | `0x0100`                                                                                                                                                                              |
| Strings                     | Manufacturer `"MD-7"`, Product `"MD-7 MIDI + HID"`, Serial `"MD7-0001"` (the same on every unit; `MD7-` + MAC since [#2](https://github.com/moriarty486/md7_sound_engine_amy/pull/2)) |
| Class                       | Composite with IAD (`bDeviceClass` MISC/COMMON/IAD)                                                                                                                                   |
| Interfaces                  | 0 = Audio Control, 1 = MIDI Streaming (EP OUT 0x01, EP IN 0x81, 64 B), 2 = HID mouse (EP IN 0x82, 8 B, 5 ms)                                                                          |
| Power                       | Bus powered, 500 mA requested                                                                                                                                                         |
| Cable                       | One virtual cable (cable 0)                                                                                                                                                           |
| Name seen by Web MIDI / DAW | `"MD-7 MIDI + HID"` (OS dependent)                                                                                                                                                    |

**Role switching:** the OTG port is _either_ USB-MIDI device _or_ USB-audio host. The choice is
saved in NVS (`md7_midi/usb` on Board C). Changing it calls `esp_restart()` on Board C
(`midi_out.c:126-137`). The Settings→USB-Audio row and the MIDI page's USB row both trigger this.

**Input handling: none.** `usb_midi_dev.c` only defines `usb_midi_dev_write()`. Nothing calls
`tud_midi_read`/`tud_midi_stream_read` or `tud_midi_available` anywhere in the repo. The OUT
endpoint exists because the class descriptor requires it, but bytes sent to the device are
dropped by TinyUSB's FIFO. Web MIDI can open the output port, but anything sent to it has no effect.
[#4](https://github.com/moriarty486/md7_sound_engine_amy/pull/4) (in review) reads it.

**Output bug (found 2026-12-07):** `usb_midi_dev_write()` passes 4-byte event packets to
`tud_midi_stream_write()`, which takes raw MIDI bytes, so each message reaches the host after a
stray single-byte packet holding its CIN (for example `09` before a note on). Fixed in [sound engine #4](https://github.com/moriarty486/md7_sound_engine_amy/pull/4).

## 2. BLE-MIDI + BLE-HID (Board C)

Source: `md7_sound_engine_amy/main/ble_midi.c`

| Field               | Value                                                                           |
| ------------------- | ------------------------------------------------------------------------------- |
| Stack               | Bluedroid GATTS, app id `0x4D37`                                                |
| Advertised name     | `"MD-7 MIDI"`                                                                   |
| MIDI service        | `03B80E5A-EDE8-4B33-A751-6CE34EC4C700`                                          |
| MIDI characteristic | `7772E5DB-3868-4112-A1A9-F2669D106BF3` (declared read, write-no-rsp; see below) |
| HID                 | Service 0x1812 (mouse, same report as USB)                                      |
| Hosts               | One connection at a time                                                        |

Outgoing packets use the standard BLE-MIDI framing:
`[0x80|ts_hi6][0x80|ts_lo7][status][d1][d2]`, one message per notify (`ble_midi.c:467-476`).

**Input handling: none.** `ESP_GATTS_WRITE_EVT` only stores CCCD writes. Writes to the MIDI
characteristic are acknowledged and then dropped (`ble_midi.c:386-401`). [#4](https://github.com/moriarty486/md7_sound_engine_amy/pull/4)
(in review) parses them.

The characteristic declaration (`s_decl_128`, `ble_midi.c:68-69`) lists Read and
Write-without-response but not Notify, which the BLE-MIDI spec requires; notifications are sent
anyway once the host writes the CCCD. Strict hosts may refuse to subscribe. Raised in [sound engine #4](https://github.com/moriarty486/md7_sound_engine_amy/pull/4).

Web Bluetooth note: an editor could reach this GATT service from Chrome. It would still need
firmware that parses the writes.

## 3. Transport rules (both boards)

- Only one MIDI transport is active: BLE **or** USB. If both are requested, USB wins and BLE is
  dropped (`midi_out.c:resolve_exclusive`, `mode_midi.c:load_config`).
- MIDI channel 1–16 applies to all outgoing messages.
- Settings are stored twice. Board C keeps NVS ns `md7_midi`, keys `ble`, `usb`, `ch` (u8).
  Board A keeps NVS ns `md7midi`, keys `ble`, `usb`, `ch`, `m0m`, `m0p`, `m1m`, `m1p` (u8).
  Board C's copy is the source of truth. Board A adopts it via `CMD_MIDI_STATUS`.

## 4. What MIDI is actually transmitted

Source: `md7_sound_engine_amy/main/midi_out.c`

| Event         | Message       | When                                                                                           |
| ------------- | ------------- | ---------------------------------------------------------------------------------------------- |
| Note on       | `9n note vel` | Every note the engine plays (`amy_bridge.cpp:2030`), including sequencer and drum-looper notes |
| Mirror CC     | `Bn 01 vel`   | Right after every note on (`MIDI_OUT_CC_MIRROR = 1`)                                           |
| Note off      | `8n note 00`  | `amy_bridge.cpp:2069`                                                                          |
| Mirror CC     | `Bn 01 00`    | Right after every note off                                                                     |
| All notes off | `Bn 7B 00`    | Panic                                                                                          |
| CC7 volume    | `Bn 07 val`   | **Intended**, but see the bug below                                                            |

USB packets use CIN = status high nibble, cable 0 (`midi_out.c:175-183`). No running status,
clock, program change, pitch bend, aftertouch or SysEx is ever transmitted.

### Bug: the CC7 knob feature never reaches the host

The MIDI page lets M0 or M1 be set to "MIDI CC7". Board A then sends `CMD_MIDI_CC (0x62) + cc + value`
to Board C (`md7_display/main/comm/sound_comm.c:1034`, `mode_midi.c:pump_one`). Board C's
UART dispatcher (`md7_sound_engine_amy/main/comm/uart_slave_c.c`) **has no `case CMD_MIDI_CC`**,
so the frame is ignored and `midi_out_cc()` is never called with CC7. The manual and spec say
CC7 works. In practice only CC1 is emitted. Fixed on `main` by
[#2](https://github.com/moriarty486/md7_sound_engine_amy/pull/2); not released yet.

## 5. HID mouse (USB and BLE)

5-byte report: `buttons, dx(int8), dy(int8), wheel(int8), pan(int8)` (`usb_midi_dev.c:172-180`,
`ble_midi.c:478-489`). The descriptor is in `md7_sound_engine_amy/main/hid_mouse_desc.h`.

The disc "Feature" settings on the MIDI page (Board A `mode_midi.c:pump_one`):

| Value (enum `MIDI_PC_*`) | UI label  | Output                                                                                                 |
| ------------------------ | --------- | ------------------------------------------------------------------------------------------------------ |
| `MIDI_PC_OFF`            | Off       | —                                                                                                      |
| `MIDI_PC_WHEEL`          | Scroll Y  | HID wheel, 1 step per 6° of rotation, sign inverted                                                    |
| `MIDI_PC_SCROLL_X`       | Scroll X  | HID pan, 1 step per 6°                                                                                 |
| `MIDI_PC_POINTER`        | Pointer X | HID dx, 1 px per 1.5°                                                                                  |
| `MIDI_PC_CC_VOL`         | MIDI CC7  | CC7 = round(abs_angle/360 × 127), at most every 100 ms (not delivered before sound engine #2, see bug) |

Disc "Control" (feel) settings (`MIDI_MOTOR_*`): Detents 101, Detents 9, Free spin, Spring return,
Clicks 24. Default is Detents 101. M0's reported angle is offset by 180° to match the disc marker
(`mode_midi.c:m0_user_deg`).

These features work in every mode, not only on the MIDI page.

## 6. Board A USB console (USB-C _Power In_ port): a usable host channel

Board A's sdkconfig sets `CONFIG_ESP_CONSOLE_SECONDARY_USB_SERIAL_JTAG=y`. The port shows up as
the standard ESP32-S3 USB-Serial-JTAG CDC device (VID `0x303A`, PID `0x1001`). Chrome's
**Web Serial** API can open it.

Output: everything `ESP_LOGx` prints goes to this console (`I (ms) TAG: message`).

Input: `screen_capture_cmd_task` in `md7_display/main/core/synthesizer_app.c:633+` reads
`/dev/secondary` one byte at a time into a **24-char line buffer**. Lines end with `\r` or `\n`.
It is a debug/test interface that host scripts already use (`scripts/capture_now.py`,
`diag_harness.py`, `e2e_*.py`). The commands most relevant to an editor:

| Command                                                            | Effect                                                                                                        |
| ------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------- |
| `cap`                                                              | Dump the current screen as hex BMP strips between `<<<BMP_START>>>` / `<<<BMP_END>>>` (only after 8 s uptime) |
| `tre`                                                              | Dump the live LVGL widget tree (host decoder: `scripts/ui_svg.py`)                                            |
| `tfp` / `tm` / `sq` / `lp` / `bm` / `tt`                           | Switch mode: Free Play / MIDI / Sequencer / Looper / Beat&Sampler / Turntable                                 |
| `kn<note>` / `kh<note>` / `kx<note>`                               | Tap / hold / release a key (MIDI note, 60 = C4, 72 = C5) through the real key handler                         |
| `nf`, `tfn`/`tfh`/`tfu`, `nf0`/`nf1`                               | Fn tap / down / hold / up                                                                                     |
| `ma<deg>` / `mb<deg>`                                              | Drive M0 / M1 to an absolute angle                                                                            |
| `m<n>` / `w<n>` / `j<n>` / `i<n>`                                  | Simulate M0/M1 notch moves or inject motor frames                                                             |
| `oc<n>`                                                            | Global octave −2..+2                                                                                          |
| `k1`/`k2`/`k3`, `la1..3`, `sa1..3`, `tj1..3`, `tma1`/`tma3`, `sx1` | Press AUX buttons in a given mode                                                                             |
| `sn<0..12>`                                                        | Sequencer key                                                                                                 |
| `b<n>`, `v<1-4><val>`, `mu<1-4>`                                   | Sequencer loop bars, track volume, mute                                                                       |
| `sq?`, `st?`, `sp?`, `lq`, `bs?`, `tms`, `lk?`, `vu?`, `mem`, `sl` | State dumps (sequencer, tracks, pattern, looper, sampler, MIDI status, link health, VU, memory, slot list)    |
| `tmu0`/`tmu1`, `ut`                                                | USB MIDI role off/on, USB-audio role toggle (reboot Board C)                                                  |
| `mv0/25/50/100`                                                    | Mic gain                                                                                                      |
| `fxs` / `fxx`                                                      | Open / close Sound FX browser                                                                                 |
| `diag`, `dfake`, `dauto`, `dres`, …                                | Factory self-test harness                                                                                     |

Limits for editor use:

- It is **input simulation plus log scraping**. There is no `get param` or `set param` with a value.
- Replies are free-form log lines. Only the diag harness emits stable machine-readable lines.
- The commands are marked DEBUG/TEMP in places. They could change in any release.
- The 24-byte line limit rules out long payloads.
- Power In is also the power port, so the editor's USB cable would power the unit.

Still, this console is a single, already-present, driverless Web Serial channel into the
**UI master**. Board A owns all the user-facing state (see `05-…`) and already relays it to
Boards B and C. A proper editor protocol could be added here as new console commands
(for example `get`/`set`/`dump` lines, or a binary framed mode) without touching the
MIDI stacks.

## 7. Board C console

Board C has its own USB-Serial-JTAG console. It only exists while the OTG port is **not** in
USB-MIDI or USB-audio mode. `raw_pwr_test.c` has a bench-only console task, and there is no
general command parser. It is not a practical editor channel.

## 7b. AMY's built-in SysEx handler (present, unreachable)

The bundled AMY library has a SysEx parser for `F0 00 03 45 <ASCII AMY wire message> F7`
(`md7_sound_engine_amy/main/amy/amy_midi.c:225`). Board C configures AMY with
`midi = AMY_MIDI_IS_UART, midi_in = -1` (`amy_bridge.cpp:585-586`), and nothing passes
USB/BLE MIDI-in bytes to it, so it never runs. It is the cheapest route to remote control
(see `09-editor-feasibility.md`, option C). The wire field table is in doc 04.

## 8. Wi-Fi

Present on the hardware, never started (spec, manual). It is not available as a transport today.
