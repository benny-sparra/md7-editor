# 03 — Internal inter-board protocol (md7_protocol)

Source: `md7_protocol/include/md7_protocol.h` (the single shared copy), `md7_uart_frame.h`.
Older but readable: `md7_display/docs/SYNTHESIZER_ARCHITECTURE.md` §2–3. It is out of date
(for example it lists `CMD_SET_SOUND_FX` with 1 byte and detents with 1 byte).

These links are **internal** board-to-board UARTs. They are not exposed on any user port.
They matter to the editor because:

- every user-editable sound or setting change ends up as one of these frames, so they define
  the real parameter set and value ranges;
- an editor protocol added to Board A (or C) would most naturally translate into these same
  commands. A "remote control" layer could even be a thin tunnel for them.

## Topology

```
              UART1 460800            UART2 460800
              (pin_config_a.h:34,42; the architecture doc's "115200" for A↔B is stale)
Board B (FOC) <────────────> Board A (UI master) <────────────> Board C (AMY audio)
 ESP32                         ESP32-S3                          ESP32-S3
                               GPIO3 TX → B GPIO16               GPIO42 TX → C GPIO39
                               GPIO46 RX ← B GPIO4               GPIO41 RX ← C GPIO38
```

Board A is the master. B and C never talk to each other. The I²C addresses in the header
(0x08/0x09/0x0A, AS5600 0x36) are legacy. The command codes date from the I²C era and are reused.

## Frame format

```
SYNC 0xAA | LEN | CMD | DATA[0..N-1] | CS
LEN = 1 + N            (CMD + data, so max 129)
CS  = LEN ^ CMD ^ DATA[0] ^ … ^ DATA[N-1]
N  <= 128              (UART_FRAME_MAX_DATA)
```

Multi-byte values are big-endian unless a `_lo,_hi` order is stated.
Heartbeat: A sends `CMD_PING 0xFF` every 1 s and expects `CMD_PONG 0xFE` within 2 s. From C,
the PONG carries CPU load and an underrun flag.

## Command table

Direction key: A→B, B→A, A→C, C→A. The `File:` column of each entry in the header is the
authority. Response layouts for C→A are expanded in `04-board-c-sound-engine.md`, and for B→A
in `07-board-b-motor-knobs.md`.

### Board A ⇄ Board B (motors)

| Code      | Name                   | Dir          | Payload                                                                 |
| --------- | ---------------------- | ------------ | ----------------------------------------------------------------------- |
| 0x10      | CMD_SET_MOTOR_ANGLE    | A→B          | motor, angle_hi, angle_lo                                               |
| 0x11      | CMD_READ_MOTOR_ANGLE   | A→B          | motor → angle_hi, angle_lo                                              |
| 0x12      | CMD_SET_MOTOR_MODE     | A→B          | motor, mode (`motor_mode_t`)                                            |
| 0x13      | CMD_SET_MOTOR_TORQUE   | A→B          | motor, torque                                                           |
| 0x14      | CMD_SET_MOTOR_DETENTS  | A→B          | motor, detents (u16 BE)                                                 |
| 0x15      | CMD_READ_BOTH_ANGLES   | A→B          | → m0_hi, m0_lo, m1_hi, m1_lo                                            |
| 0x16      | CMD_OCTAVE_SHIFT       | B→A          | octave (int8)                                                           |
| 0x17      | CMD_MOTOR_STATUS       | B→A          | angles(4), octave, notches(2), signed velocity cdeg/s(4)                |
| 0x18      | CMD_CALIBRATE_ZERO     | A→B          | — (reset zero offset)                                                   |
| 0x19      | CMD_SNAP_TO_ZERO       | A→B          | motor_mask (1=M0, 2=M1, 3=both)                                         |
| 0x1A      | CMD_MANUAL_OVERRIDE    | B→A          | motor (user grabbed the knob)                                           |
| 0x1B      | CMD_LOOPER_CASCADE     | A→B          | enable (M0→M1 cascade)                                                  |
| 0x1C      | CMD_LOOPER_CASCADE_ACK | B→A          | enable, ok                                                              |
| 0x1D      | CMD_MOTOR_ESTOP        | A→B          | — (latched stop)                                                        |
| 0x1E      | CMD_SET_MOTOR_VELOCITY | A→B          | motor, signed cdeg/s hi, lo                                             |
| 0x1F      | CMD_DJ_SPIN            | A→B          | motor, on (33⅓ RPM platter)                                             |
| 0x20      | CMD_DIAG_MOTOR         | A→B / B→A    | motor → motor, field_status, healthy, angle_cdeg(2), velocity_cdeg_s(2) |
| 0x21      | CMD_DIAG_MOTOR_DRIVE   | A→B / B→A    | motor → motor, ok_bits, resp1(2), resp2(2), resp3(2) mrad/s             |
| 0x22      | CMD_SET_MOTOR_LIMITS   | A→B          | motor, lo_cdeg(2 BE), hi_cdeg(2 BE); lo==hi disables                    |
| 0x50/0x51 | CMD_UART_TEST / _ACK   | A→B/C, echo  | seq(2) + payload                                                        |
| 0xFF/0xFE | CMD_PING / CMD_PONG    | A→B/C, reply | —                                                                       |

`motor_mode_t`: 0 DETENT, 1 FREE_SPIN, 2 SPRING_RETURN, 3 END_STOP, 4 HAPTIC_CLICKS, 5 FINE_DETENT.

### Board A → Board C: notes, sound, global

| Code        | Name                            | Payload                  | Notes                                                                                                    |
| ----------- | ------------------------------- | ------------------------ | -------------------------------------------------------------------------------------------------------- |
| 0x30        | CMD_NOTE_ON                     | note, velocity           |                                                                                                          |
| 0x31        | CMD_NOTE_OFF                    | note, velocity           |                                                                                                          |
| 0x32        | CMD_SELECT_PRESET               | preset(1)                | `sound_preset_t`: 0 ANALOG, 1 FM, 2 SAMPLER (legacy)                                                     |
| 0x33        | CMD_SET_PARAM                   | param_id, value          | see `param_id_t` below                                                                                   |
| 0x34        | CMD_SET_BPM                     | bpm_hi, bpm_lo           |                                                                                                          |
| 0x35        | CMD_PLAY_CHORD                  | root, quality            | `chord_quality_t`: 0 MAJOR, 1 MINOR, 2 DIM, 3 AUG                                                        |
| 0x36        | CMD_SET_OCTAVE                  | octave (int8)            |                                                                                                          |
| 0x37        | CMD_REQ_STATUS                  | — → 7-byte status        |                                                                                                          |
| 0x38        | CMD_LOOPER_CTL                  | track, action            | `looper_action_t`: 0 RECORD, 1 PLAY, 2 STOP, 3 OVERDUB, 4 CLEAR                                          |
| 0x39        | CMD_SET_DRUM_PATTERN            | pattern                  |                                                                                                          |
| 0x3A        | CMD_ALL_NOTES_OFF               | —                        | panic                                                                                                    |
| 0x3B        | CMD_SET_MUTE                    | mute                     | 1 = mute local notes                                                                                     |
| 0x3C        | CMD_SET_SOUND_FX                | sound_fx_lo, sound_fx_hi | **this is the patch number**, 0–257 factory (`NUM_PATCHES 258`) and higher for user WAV slots (258..359) |
| 0x3D        | CMD_KEYPRESS_BITS               | mask_lo, mask_hi         | 12-key bitmask, fire-and-forget                                                                          |
| 0x3F        | CMD_SET_SPEAKER_VOL             | vol_pct 0–100            |                                                                                                          |
| 0x40        | CMD_SET_HP_VOL                  | vol_pct 0–100            |                                                                                                          |
| 0x47        | CMD_SET_SUSTAIN                 | 0/1                      |                                                                                                          |
| 0x4D        | CMD_PITCH_BEND                  | bend_lo, bend_hi         | 14-bit, centre 8192                                                                                      |
| 0x53        | CMD_SET_USB_AUDIO               | enabled                  | persists and reboots C into USB-host role                                                                |
| 0x54        | CMD_SET_USB_VOL                 | vol_pct 0–100            |                                                                                                          |
| 0x76        | CMD_SET_MIC_VOL                 | gain_pct 0–100           |                                                                                                          |
| 0x89        | CMD_SET_DUAL_OUT                | enabled                  | speaker stays on with headphones                                                                         |
| 0x5C / 0x5E | CMD_VU_STREAM / CMD_WAVE_STREAM | enabled                  | 30 Hz feeds                                                                                              |

`NUM_PATCHES = 258`: 0–127 Juno-106, 128–255 DX7, 256 dpwe piano, 257 amyboard.

### `param_id_t` (CMD_SET_PARAM): the closest thing to a "sound parameter map"

| ID   | Name                | Note                                                                         |
| ---- | ------------------- | ---------------------------------------------------------------------------- |
| 0x00 | PARAM_VOLUME        |                                                                              |
| 0x01 | PARAM_FX_TYPE       | `effect_type_t`: 0 REVERB, 1 DELAY, 2 CHORUS, 3 FILTER, 4 TREMOLO, 5 FLANGER |
| 0x02 | PARAM_FX_MIX        | alias "REVERB"                                                               |
| 0x03 | PARAM_FX_TIME       | alias "DELAY"                                                                |
| 0x04 | PARAM_FX_FEEDBACK   |                                                                              |
| 0x05 | PARAM_FX_RATE       | alias "CHORUS"                                                               |
| 0x06 | PARAM_FILTER_CUTOFF |                                                                              |
| 0x07 | PARAM_FILTER_RES    |                                                                              |
| 0x08 | PARAM_MOTOR0_ASSIGN | A-side only, never sent                                                      |
| 0x09 | PARAM_MOTOR1_ASSIGN | A-side only, never sent                                                      |
| 0x0A | PARAM_ARP_MODE      | A-side only                                                                  |
| 0x0B | PARAM_ARP_OCTAVES   | A-side only                                                                  |
| 0x0C | PARAM_SOUND_C1      |                                                                              |
| 0x0D | PARAM_SOUND_C2      |                                                                              |
| 0x0E | PARAM_VIBRATO       | 0 = off, else depth                                                          |
| 0x0F | PARAM_ADSR_ATTACK   |                                                                              |
| 0x10 | PARAM_ADSR_DECAY    |                                                                              |
| 0x11 | PARAM_ADSR_SUSTAIN  |                                                                              |
| 0x12 | PARAM_ADSR_RELEASE  |                                                                              |
| 0x13 | PARAM_FILTER_TYPE   | 0 LP12, 1 LP24, 2 BP, 3 HP                                                   |
| 0x14 | PARAM_FILTER_ENV    | EG → cutoff depth                                                            |
| 0x15 | PARAM_FILTER_KBD    | key tracking                                                                 |
| 0x16 | PARAM_FILTER_MOD    | LFO → cutoff depth                                                           |

All values are 1 byte (0–127 in practice). Which IDs Board C actually implements, and the
scaling math for each, are in `04-board-c-sound-engine.md`.

`motor_assign_t` (legacy): 0 FILTER_CUTOFF, 1 FILTER_RES, 2 FX_MIX, 3 FX_TIME, 4 VOLUME, 5 BPM, 6 ARP_RATE, 7 NONE.

### Sequencer, looper, drums (A→C)

| Code | Name                  | Payload                                                                                                                                     |
| ---- | --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| 0x48 | CMD_DRUM_NOTE         | drum_note, velocity                                                                                                                         |
| 0x49 | CMD_SEQUENCER_RUN     | 0 stop / 1 play                                                                                                                             |
| 0x4A | CMD_SEQUENCER_CLEAR   | —                                                                                                                                           |
| 0x4B | CMD_BEAT_PULSE        | C→A: step, total_steps                                                                                                                      |
| 0x4C | CMD_DRUMS_ON          | —                                                                                                                                           |
| 0x4E | CMD_SET_PATTERN_LEN   | len                                                                                                                                         |
| 0x7B | CMD_SEQ_NOTE          | step, pattern_len, note, vel, dur_steps, target (0 GM drums, 1 melodic, 2 patch sampler), tag, tag_off                                      |
| 0x80 | CMD_SEQ_TRK_SETUP     | track, type (0 NOTES, 1 SAMPLER, 0xFF OFF), patch_lo, patch_hi                                                                              |
| 0x81 | CMD_SEQ_TRK_KIT       | track + 13 × {kind (0 NONE, 1 WAV, 2 DRUM), val_lo, val_hi, bank} (53 B)                                                                    |
| 0x82 | CMD_SEQ_TRK_NOTE      | track, on, note, vel                                                                                                                        |
| 0x83 | CMD_SEQ_TRK_PARAM     | track, param, value. `seq_trk_param_t`: 0 ATK, 1 LPF, 2 HPF, 3 PITCH (reserved), 4 REL, 5 PAN (64 = centre), 6 VOL (127 = full), all 0..127 |
| 0x87 | CMD_LOOPER_VOICE_NOTE | voice, drum_note, vel                                                                                                                       |
| 0x88 | CMD_LOOPER_VOICE_FX   | voice, pan 0..127, pitch (semitones + 24; 24 = 0). voice 0xFF = looper-active flag                                                          |

`SEQ_TRK_COUNT = 4`, `SEQ_TRK_KEYS = 13` (C4..B4 + C-HIGH).

### Sampler, SD and slots (A⇄C)

| Code      | Name                       | Dir | Payload                                                                                                    |
| --------- | -------------------------- | --- | ---------------------------------------------------------------------------------------------------------- |
| 0x41      | CMD_SD_LIST                | A→C | [path_len, path] (empty = root)                                                                            |
| 0x43      | CMD_SD_LIST_RESP           | C→A | listing entry (dirs flagged 0x04)                                                                          |
| 0x42      | CMD_SD_LOAD                | A→C | bank, preset_idx, fname_len, fname                                                                         |
| 0x44      | CMD_SD_LOAD_RESP           | C→A | bank, result, preset_cnt, name_len, name                                                                   |
| 0x45/0x46 | CMD_SD_LIST_PRESETS(_RESP) | A⇄C | SF2 preset listing                                                                                         |
| 0x63      | CMD_SD_UNLOAD              | A→C | bank                                                                                                       |
| 0x8A      | CMD_SD_MAKE_TEST           | A→C | debug                                                                                                      |
| 0x60      | CMD_SAMPLER_MODE           | A→C | enabled, bank (0xFF = last loaded)                                                                         |
| 0x61      | CMD_SAMPLER_KIT            | A→C | 13 × {slot_lo, slot_hi, bank} (slot 0xFFFF = none)                                                         |
| 0x64/0x65 | CMD_SLOT_INFO(_RESP)       | A⇄C | slot → slot(2), ok, rate_hz(4), ch, frames(4), dur_ms(4), trim_start(4), trim_end(4)                       |
| 0x66/0x67 | CMD_WAVEFORM(_RESP)        | A⇄C | slot, buckets → seq, total, n, n×(min,max int8)                                                            |
| 0x68/0x69 | CMD_TRIM_SET(_RESP)        | A⇄C | slot(2), start(4), end(4) frames → slot, ok                                                                |
| 0x6A/0x6B | CMD_SLOT_SET(_RESP)        | A⇄C | slot(2), fname_len, fname → slot, ok                                                                       |
| 0x6C/0x6D | CMD_SLOT_LIST_REQ/RESP     | A⇄C | → total, idx, slot(2), name_len, name (one frame per slot)                                                 |
| 0x6E/0x6F | CMD_SLOT_BANK_LOAD(_RESP)  | A⇄C | slot(2), bank → slot, bank, ok                                                                             |
| 0x70/0x71 | CMD_KIT_GET(_RESP)         | A⇄C | → ok, 13 × slot(2)                                                                                         |
| 0x72/0x73 | CMD_KIT_SET(_RESP)         | A⇄C | 13 × slot(2) → ok                                                                                          |
| 0x74/0x75 | CMD_MIC_REC / CMD_MIC_RESP | A⇄C | action (1 start, 0 stop, 2 status, 3 clear, 4 cancel+delete) → state, level, peak, secs(2), name_len, name |
| 0x77/0x78 | CMD_SLOT_PITCH_SET(_RESP)  | A⇄C | slot(2), semi, cents → slot, ok                                                                            |
| 0x79/0x7A | CMD_SLOT_PATCH_ARM(_RESP)  | A⇄C | slot(2) → slot, ok                                                                                         |

### DJ / Turntable (A→C)

0x55 CMD_DJ_LOAD (deck, fname_len, fname) · 0x56 CMD_DJ_TRANSPORT (deck, playing) ·
0x57 CMD_DJ_MIX (param: 0 CROSSFADER, 1 MASTER, 2 EQ_TILT; value 0–100) · 0x58 CMD_DJ_SCRUB
(deck, signed cdeg(2)) · 0x59 CMD_DJ_STATUS · 0x5A CMD_DJ_RATE (deck, signed permille(2), 1000 = 33⅓) ·
0x5B CMD_DJ_POS (deck, signed cdeg(4)).

### MIDI / USB / misc (A⇄C)

| Code           | Name                         | Dir | Payload                                                             |
| -------------- | ---------------------------- | --- | ------------------------------------------------------------------- |
| 0x62           | CMD_MIDI_CC                  | A→C | cc, value (**not handled by Board C**, see doc 02)                  |
| 0x7C           | CMD_MIDI_CFG                 | A→C | flags (bit0 BLE, bit1 USB), channel 1–16                            |
| 0x7D           | CMD_MIDI_HID                 | A→C | kind (0 scroll, 1 move), dx, dy                                     |
| 0x7E           | CMD_MIDI_STATUS_REQ          | A→C | —                                                                   |
| 0x7F           | CMD_MIDI_STATUS              | C→A | ble, usb, adv, conn, mounted, ch, notes(2) (+ ble_stage, ble_error) |
| 0x3E           | CMD_BTN_EVENT                | C→A | btn_id, state                                                       |
| 0x52           | CMD_HP_STATUS                | C→A | plugged                                                             |
| 0x5D           | CMD_VU_LEVEL                 | C→A | level 0–100                                                         |
| 0x5F           | CMD_WAVE_DATA                | C→A | 128 × int8                                                          |
| 0x8B           | CMD_USB_HEADSET_REPORT       | C→A | len, raw HID, USB volume                                            |
| 0x84/0x85/0x86 | CMD_DIAG_CODEC / _TONE / _SD | A⇄C | factory diagnostics                                                 |
| 0xFD           | CMD_ACK_KEYPRESS             | C→A | deprecated                                                          |

### `sound_fx_t` (legacy ML_SynthTools engine list, 0–24)

0 MULTISAW_SAW, 1 MULTISAW_SINE, 2 MULTISAW_TRIANGLE, 3 MULTISAW_SQUARE, 4 FMSYNTH_EPIANO,
5 FMSYNTH_BELL, 6 EPIANO_PIANO, 7 EPIANO_STRINGS, 8 MULTISAW_JUNO_POLY, 9 EPIANO_FLUTE,
10 EASYSYNTH_BRASS, 11 EPIANO_OCEAN_PAD, 12 EASYSYNTH_CLARINET, 13 EPIANO_WURLI,
14 EPIANO_VOX_AHH, 15 EASYSYNTH_VIBRAPHONE, 16 EPIANO_ACOUSTIC, 17 EASYSYNTH_HARP,
18 EPIANO_HUMMING, 19 MULTISAW_ROBBO, 20 MULTISAW_SHUTTER, 21 MULTISAW_SAWSQUARE,
22 ORGAN_JAZZ, 23 ORGAN_FULL, 24 ORGAN_SOFT.

The header separates this from the AMY patch bank, but on the wire `CMD_SET_SOUND_FX` now
carries the 0–257(+) AMY patch index. Check `04-…` for how Board C interprets it today.
