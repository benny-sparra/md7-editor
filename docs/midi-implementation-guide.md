# MD-7 MIDI implementation guide

For players connecting an MD-7 to other gear, and for developers writing software for it.

|          |                                                                         |
| -------- | ----------------------------------------------------------------------- |
| Model    | MD-7                                                                    |
| Firmware | The `main` branches as of 2026-12-27; both boards call themselves 1.0.1 |
| Guide    | Version 1.0, 2026-12-27                                                 |

This is an independent guide, written from the firmware's source code. It isn't a Mach Devices
publication. A unit does only what the firmware on it does: older firmware can call itself 1.0.1
too, and released firmware may receive no MIDI at all. To find out, send the state request in
[section 3.4](#34-reading-the-current-state), or a [Device Inquiry](#61-device-inquiry).

**Conventions**

- **Free Play** is the mode the MD-7's menu calls **Synthesizer** since firmware 1.0.5.
- Bytes are hexadecimal. `n` is the MIDI channel, 0–F for channels 1–16. Examples use channel 1.
- **†** marks behaviour read from the source and not known to have been tried on an MD-7. Nothing
  here has been tried over Bluetooth.
- _Source_ lines point to the firmware: `A:` is `md7_display/main/` at `39b57053`, `C:` is
  `md7_sound_engine_amy/main/` at `a216e9ee`, and `P:` is `md7_protocol/include/md7_protocol.h` at
  `114a7907`.

**Contents:** [1 Connecting](#1-connecting) · [2 Receive data](#2-receive-data) ·
[3 Transmit data](#3-transmit-data) · [4 Controllers and patches](#4-controllers-and-patches) ·
[5 Clock and transport](#5-clock-and-transport) · [6 System exclusive](#6-system-exclusive) ·
[7 Implementation chart](#7-implementation-chart)

---

## 1. Connecting

Turn MIDI on in the Fn menu's **MIDI / USB** page. Both connections start switched off.

|                | USB                                                     | Bluetooth †                                                                |
| -------------- | ------------------------------------------------------- | -------------------------------------------------------------------------- |
| Where          | The Data port                                           | Bluetooth LE MIDI                                                          |
| Name           | MD-7 MIDI + HID                                         | MD-7 MIDI                                                                  |
| Notes          | One MIDI port, plus a mouse for the disc features       | Short messages both ways; most SysEx replies are lost ([6.2](#62-framing)) |
| For developers | VID `303A`, PID `4D37`, serial `MD7-` and 12 hex digits | Standard BLE-MIDI service `03B80E5A-EDE8-4B33-A751-6CE34EC4C700`           |

- Only one of the two can be on. USB MIDI and USB audio share the port, so turning one on turns the
  other off, and the sound board restarts.
- **Channel:** one channel, 1–16 (1 to start with), for sending and receiving in every mode.
  Messages on other channels are ignored. There is no omni.

_Source:_ `C:midi_out.c:40-48,66-104,125-173`, `C:usb_midi_dev.c:100-140`, `C:ble_midi.c:5-6,41`,
`A:modes/mode_midi.c:117-138`, `A:modes/midi_in_map.c:49`

## 2. Receive data

### 2.1 What each mode receives

| Mode               | Notes              | Controllers, bend and patch | Clock and transport          |
| ------------------ | ------------------ | --------------------------- | ---------------------------- |
| **Free Play**      | 0–127              | All in this section         | —                            |
| **Beat & Sampler** | 60–72, the 13 pads | CC120 and CC123 only        | —                            |
| **Sequencer**      | —                  | —                           | Clock, Start, Continue, Stop |
| **Drum Looper**    | —                  | —                           | Clock, Start, Continue, Stop |
| **Turntable**      | —                  | —                           | —                            |
| **MIDI / USB**     | —                  | —                           | —                            |
| **Settings**       | —                  | —                           | —                            |

Clock and transport also need **MIDI Clock** set to External ([section 5](#5-clock-and-transport)).
System exclusive works in every mode.

Changing mode releases every note, the sustain pedal and the bend held over MIDI. Volume, expression
and pan apply only in Free Play and return when you come back to it.

_Source:_ `A:modes/midi_in.c:101-115,209-237`, `A:modes/midi_in_map.c:114-131`,
`A:modes/midi_clock.c:116-132`

### 2.2 Channel voice messages

**Note off** — `8n kk vv`, or `9n kk 00`

- `kk` = note, 00–7F. The release velocity is ignored.

**Note on** — `9n kk vv`

- `kk` = note, 00–7F (middle C, 60, is the MD-7's lowest key with the octave at 0).
- `vv` = velocity, 01–7F.
- Notes sound at the pitch received: the MD-7's own octave setting doesn't move them. They don't
  feed the arpeggiator or the strum.
- In Beat & Sampler, note 60 is the first pad and 72 (C-HIGH) the last. Others are silent.
- The factory patches play 4 notes at once, user WAV slots 8.

> **Watch for loops †.** Notes the MD-7 receives are sent back out, each with a CC105, and CC120 or
> CC123 comes back as CC123. If your sequencer passes MIDI through to the MD-7, turn that off or
> filter it.

**Pitch bend** — `En ll mm` (Free Play)

- `mm ll` = 00 00 to 7F 7F, centre 40 00. The range is fixed at ±2 semitones.

**Program Change** — `Cn pp` (Free Play)

- `pp` = program, 00–7F, in the bank last chosen with CC0. See [4.3](#43-banks-and-programs).
- A patch number of 360 or more is ignored, and so is any Program Change while the sound browser is
  open.
- The patch is remembered 2 seconds after the last change, for the next power-on.

**Aftertouch** (`An`, `Dn`) is ignored.

_Source:_ `A:modes/midi_in.c:32,152-176`, `A:modes/midi_in_map.c:40-112`,
`A:modes/midi_in_map.h:39,72-73`, `C:amy_bridge.cpp:2181-2183,2376-2419,2466-2496,2654-2662`,
`C:midi_out.c:222-240`, `C:comm/uart_slave_c.c:709-713`

### 2.3 Control Change

`Bn cc vv`, in Free Play. The full table is in [4.1](#41-controllers).

- **Sound settings** (CC1, 71–75, 77, 79, 102–104) work as if you had turned the disc: the screen
  follows. The disc takes a setting back when you next move it.
- **CC64 †** is a switch: 00–3F off, 40–7F on.
- **CC7, CC10 and CC11** shape Free Play's sound separately from the MD-7's own volume control, and
  the MD-7 never sends them back.

### 2.4 Channel mode messages

| CC  | Name                | Bytes      | Effect                                                                                                                                                      |
| --- | ------------------- | ---------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 119 | State request       | `Bn 77 vv` | The MD-7 answers with its patch and sound settings ([3.4](#34-reading-the-current-state)). Any value. CC119 has no standard meaning; this is the MD-7's own |
| 120 | All Sound Off       | `Bn 78 00` | Stops all notes                                                                                                                                             |
| 121 | Reset Controllers † | `Bn 79 00` | Bend to centre, sustain off, mod to 0, expression to 127. Volume and pan stay                                                                               |
| 123 | All Notes Off       | `Bn 7B 00` | The same as CC120                                                                                                                                           |

CC122 and 124–127 are ignored.

_Source:_ `A:modes/midi_in_map.c:80-107`, `A:modes/midi_in.c:51-77,177-206`,
`A:modes/mode_freeplay.c:1977-2001`

## 3. Transmit data

### 3.1 What each mode sends

| Mode               | Notes                                                          | Other messages                                                               |
| ------------------ | -------------------------------------------------------------- | ---------------------------------------------------------------------------- |
| **Free Play**      | Keys, 36–96 across the five octaves. Strum and arpeggiator too | Pitch bend, patch, sound settings                                            |
| **Beat & Sampler** | Keys 60–71, and C-HIGH as 72 (moved by Free Play's octave †)   | CC123 when you enter the mode                                                |
| **Sequencer**      | None                                                           | Start, Clock and Stop with MIDI Clock on Send. CC123 when it starts or stops |
| **Drum Looper**    | None                                                           | Start, Clock and Stop with MIDI Clock on Send                                |
| **Turntable**      | None                                                           | —                                                                            |
| **MIDI / USB**     | None: the keys work the page                                   | —                                                                            |
| **Settings**       | C-HIGH only †                                                  | —                                                                            |

**The Sequencer's and Drum Looper's own sounds aren't sent as notes.** Other gear can follow their
clock but not play their parts.

In every mode, a disc set to **MIDI CC7** on the MIDI / USB page sends CC7 ([3.3](#33-control-change)).

### 3.2 Notes

- **Note on** `9n kk vv`, then **CC105** `Bn 69 vv` with the same velocity.
- **Note off** `8n kk 00`, then **CC105** `Bn 69 00`.
- **Velocity:** the keys aren't velocity sensitive and send 100 (`64`). Strums send 40–120 by the
  disc's speed, and the arpeggiator 95.

Playing middle C: `90 3C 64  B0 69 64`, then letting go: `80 3C 00  B0 69 00`.

_Source:_ `C:midi_out.c:222-240`, `C:comm/uart_slave_c.c:670-684,775-811,1562-1581`,
`A:core/synthesizer_app.c:1791-1954`, `A:modes/mode_beat_sampler.c:1130-1131`,
`A:modes/mode_sequencer.c:1256-1294`, `A:modes/mode_freeplay.c:132-147,1520-1525,1602-1603`

### 3.3 Control Change

- **Sound settings.** Turning a disc in Free Play sends the setting's CC, at most one message every
  20 ms. Choosing a patch sends CC0 and Program Change. A value your gear set isn't sent back.
- **Pitch bend** follows the BEND disc, at most every 20 ms, and returns to centre when you leave
  BEND †.
- **CC7** comes only from a disc set to **MIDI CC7**: 0–127 over one turn. It repeats every 100 ms
  even when the disc is still, and with both discs set to CC7 only the first (M0) is sent †.

_Source:_ `A:modes/midi_in.c:33-35,117-150`, `A:modes/midi_echo.c:12-28`,
`A:modes/mode_freeplay.c:1247-1254,2228-2247`, `A:modes/mode_midi.c:55,580-589`,
`A:core/synthesizer_app.c:2983-2992`

### 3.4 Reading the current state

Send CC119 while the MD-7 is in Free Play:

```
B0 77 00
```

It answers with the patch and then each sound setting, one message every 20 ms, always in this
order. For patch 0 with the settings as they are at power-on:

```
B0 00 00  C0 00      patch 0: bank 0, program 0
B0 01 00             mod 0
B0 4A 7F             cutoff 127
B0 47 40             resonance 64
B0 66 40             filter envelope 64
B0 67 40             key tracking 64
B0 68 30             filter type 48 (LP24)
B0 4D 00             vibrato 0
B0 49 00             attack 0
B0 4B 00             decay 0
B0 4F 7F             sustain 127
B0 48 00             release 0
```

These are the values on the MD-7's panel. Until a setting is first moved, the patch plays with its
own value, which the panel doesn't know.

_Source:_ `A:modes/midi_in.c:134-150,188-190`, `A:modes/midi_in_map.c:7-19`,
`A:modes/mode_freeplay.c:79-83,2003-2012`, `C:amy_bridge.cpp:1255-1283`

## 4. Controllers and patches

### 4.1 Controllers

All values are 0–127. "In" and "Out" are Free Play unless the note says otherwise.

| CC  | Hex | Name            | In  | Out | Power-on | Effect                                                                          |
| --- | --- | --------------- | --- | --- | -------- | ------------------------------------------------------------------------------- |
| 0   | 00  | Bank Select     | O   | O   | 0        | Bank for the next Program Change. CC32 is ignored                               |
| 1   | 01  | Mod             | O   | O   | 0        | Sweeps the filter cutoff at 5.5 Hz, by up to 2 octaves each way                 |
| 7   | 07  | Volume          | O   | O   | 127      | In: scales the sound, with CC11. Out: a disc set to MIDI CC7, in any mode       |
| 10  | 0A  | Pan             | O   | X   | 64       | 0 left, 64 centre, 127 right                                                    |
| 11  | 0B  | Expression      | O   | X   | 127      | Multiplies CC7                                                                  |
| 64  | 40  | Sustain †       | O   | X   | 0        | 0–63 off, 64–127 on                                                             |
| 71  | 47  | Resonance       | O   | O   | 64       |                                                                                 |
| 72  | 48  | Release         | O   | O   | 0        | 0 to 3 s                                                                        |
| 73  | 49  | Attack          | O   | O   | 0        | 0 to 2 s                                                                        |
| 74  | 4A  | Filter cutoff   | O   | O   | 127      | 65 Hz to about 12 kHz                                                           |
| 75  | 4B  | Decay           | O   | O   | 0        | 0 to 3 s                                                                        |
| 77  | 4D  | Vibrato depth   | O   | O   | 0        | 5.5 Hz, up to 50 cents each way                                                 |
| 79  | 4F  | Sustain level   | O   | O   | 127      |                                                                                 |
| 102 | 66  | Filter envelope | O   | O   | 64       | How far the envelope opens the filter, up to 5 octaves                          |
| 103 | 67  | Key tracking    | O   | O   | 64       | How far the cutoff follows the note                                             |
| 104 | 68  | Filter type     | O   | O   | 48       | Four zones, below                                                               |
| 105 | 69  | Velocity mirror | X   | O   | —        | The velocity with each note on, 0 with each note off. Any mode that sends notes |
| 119 | 77  | State request   | O   | X   | —        | [3.4](#34-reading-the-current-state)                                            |
| 120 | 78  | All Sound Off   | O   | X   | —        | Also in Beat & Sampler                                                          |
| 121 | 79  | Reset           | O   | X   | —        | [2.4](#24-channel-mode-messages)                                                |
| 123 | 7B  | All Notes Off   | O   | O   | —        | In: also Beat & Sampler. Out: see [3.1](#31-what-each-mode-sends)               |

- **Volume curve:** CC7 and CC11 each follow a square law and multiply: level = (CC7 ÷ 127)² ×
  (CC11 ÷ 127)².
- **Envelope:** moving any of CC72, 73, 75 and 79 replaces the patch's envelope with all four, from
  the next note, until the MD-7 restarts †.
- **User WAV slots** (patches 258–359) respond to notes, velocity, volume and expression. Bend,
  sustain, pan, the filter, mod, vibrato and the envelope reach only the factory patches †.

_Source:_ `A:modes/midi_in_map.c:7-38,80-106`, `A:modes/mode_freeplay.c:82-83`,
`C:amy_bridge.cpp:253,1233-1237,1255-1316,1479-1503,1527-1539,2208-2216,2380-2407,2603-2641`,
`C:part_mix.c:11-23`

### 4.2 CC104, filter type

| Received | Filter               | Sent as |
| -------- | -------------------- | ------- |
| 0–31     | LP12, low-pass 12 dB | 16      |
| 32–63    | LP24, low-pass 24 dB | 48      |
| 64–95    | BP, band-pass        | 80      |
| 96–127   | HP, high-pass        | 112     |

Band-pass: `B0 68 50`.

_Source:_ `A:modes/mode_freeplay.c:231-240,1995-1998,2186-2189`

### 4.3 Banks and programs

Patch number = CC0 × 128 + program. The MD-7 shows the patch number; your gear may count programs
from 1.

| CC0 | Program | Patch   | Sound                                |
| --- | ------- | ------- | ------------------------------------ |
| 0   | 0–127   | 0–127   | Juno-106 bank                        |
| 1   | 0–127   | 128–255 | DX7 bank                             |
| 2   | 0       | 256     | Piano                                |
| 2   | 1       | 257     | amyboard default                     |
| 2   | 2–103   | 258–359 | User slots: WAV files on the SD card |
| 2   | 104–127 | —       | Ignored                              |
| 3 + | any     | —       | Ignored, and the bank stays selected |

| Example               | Bytes             |
| --------------------- | ----------------- |
| Patch 5               | `B0 00 00  C0 05` |
| Patch 130             | `B0 00 01  C0 02` |
| Piano (256)           | `B0 00 02  C0 00` |
| First user slot (258) | `B0 00 02  C0 02` |
| Last user slot (359)  | `B0 00 02  C0 67` |

The MD-7 keeps the last CC0 it received, so a Program Change alone stays in that bank.

_Source:_ `A:modes/midi_in_map.c:72-82`, `A:modes/midi_in_map.h:39`, `P:445-451`,
`C:amy_bridge.cpp:2470-2496`

## 5. Clock and transport

Set **MIDI Clock** in Settings (since firmware 1.0.5, in Settings → **Developer**):

| Setting                | The MD-7                                                                                              |
| ---------------------- | ----------------------------------------------------------------------------------------------------- |
| **Internal** (default) | Uses its own tempo. Sends no clock and follows none                                                   |
| **Send**               | Sends Start, Clock and Stop while the Sequencer or Drum Looper plays                                  |
| **External**           | Follows Clock, and Start, Continue and Stop while the Sequencer or Drum Looper is showing. Sends none |

The clock has been tried with the Drum Looper; the Sequencer is †. The arpeggiator keeps its own
tempo in every setting.

### 5.1 Sending

- **Start** `FA` goes out on the first step, not at the button press. The Sequencer sends a CC123
  just before it.
- **Clock** `F8` follows at 24 per quarter note until **Stop** `FC`. Nothing is sent while stopped.
- **Continue** isn't sent: playing again is always a Start.

At 120 BPM that is 48 Clocks a second, one every 20.8 ms.

### 5.2 Following

| Message       | Sequencer                                                  | Drum Looper                             |
| ------------- | ---------------------------------------------------------- | --------------------------------------- |
| Start `FA`    | Plays from step 1, even if already playing                 | Plays if paused. Doesn't move to step 1 |
| Continue `FB` | Plays on if stopped, from step 2 unless you moved the disc | The same as Start                       |
| Stop `FC`     | Stops and returns to step 1                                | Pauses                                  |

- **Locking:** the MD-7 follows from the second Clock. The tempo shows after 6 Clocks and then once
  a beat, for 20–400 BPM.
- **Too fast:** Clocks above about 180 a second (450 BPM) are dropped, apart from short bursts.
- **If the clock stops** for half a second, the MD-7 carries on by itself at the last tempo.
- **Note lengths †:** while following, the Sequencer still works out note lengths and off-grid
  timing from its own BPM. Set it to your clock's tempo.
- Song Position Pointer, Song Select and MIDI Time Code are ignored.

_Source:_ `C:midi_clock.c:66-166`, `C:midi_clock.h:32-40`, `C:comm/uart_slave_c.c:1496-1520`,
`A:modes/midi_clock.c:78-132`, `A:modes/midi_clock_map.c:5-13`,
`A:modes/mode_sequencer.c:274-278,1256-1325`, `A:modes/mode_drum_looper.c:1200-1263`,
`A:modes/mode_freeplay.c:1605-1611`

## 6. System exclusive

For software. Players can skip to the [chart](#7-implementation-chart).

The MD-7 has its own SysEx protocol for reading and changing settings, copying files to the SD card
and mirroring the screen. The full specification is `doc/sysex_implementation.md` in the sound
engine repository; this section covers what a program needs to start.

A message can be up to 512 bytes, `F0` and `F7` included. A longer one is dropped whole. SysEx for
other makers and products is ignored.

### 6.1 Device Inquiry

```
F0 7E 7F 06 01 F7
```

`7F` asks any device; the MIDI channel − 1 asks only an MD-7 on that channel. An MD-7 on channel 1
with sound board firmware 1.0.1 answers:

```
F0 7E 00 06 02 7D 4D 37 01 00 01 00 01 00 F7
```

| Bytes         | Meaning                                                                                   |
| ------------- | ----------------------------------------------------------------------------------------- |
| `00`          | MIDI channel − 1                                                                          |
| `7D`          | Manufacturer: the ID for non-commercial and development use, not one of Mach Devices' own |
| `4D 37`       | Family, "M7"                                                                              |
| `01 00`       | Model, MD-7                                                                               |
| `01 00 01 00` | Sound board firmware: major, minor, patch, 0                                              |

_Source:_ `C:midi_in_parse.c:161-182`, `C:midi_in_parse.h:33,79-86`, `C:midi_in.c:183-201`

### 6.2 Framing

```
F0 7D 4D 37 01 <seq> <cmd> <payload…> F7
```

| Field      | Value                                                                 |
| ---------- | --------------------------------------------------------------------- |
| `7D 4D 37` | Marks the message as the MD-7's                                       |
| `01`       | Protocol version                                                      |
| `<seq>`    | 01–7F, your choice. The reply carries the same number. 00 is a notice |
| `<cmd>`    | The command. A reply is the command + 40; notices are 70–7F           |

- **Every request gets one reply.** Its first payload byte is a status: `00` for OK, or an
  [error](#69-errors) with nothing after it.
- **Resending:** if no reply comes within a second, send exactly the same bytes again, before
  anything else. The MD-7 recognises the repeat and doesn't act twice.
- **Notices** arrive unasked when something changes. All but the SD card notice are for USB only.
- **Keep-alive:** the MD-7 drops a card sync or a screen mirror after 3 seconds without a message
  from you. Send `PING` every second.
- **Bluetooth †:** a reply longer than 17 bytes is never sent. That includes the one to `HELLO`, so
  use USB for this protocol.

_Source:_ `C:md7_sysex.c:128-176`, `C:md7_tunnel.c:54-67`, `C:md7_tunnel.h:21-27`,
`C:md7_card.h:21`, `C:ble_midi.c:484-490`, `C:midi_in_parse.c:135-142`, `C:midi_in.c:240-246`

### 6.3 Data types

SysEx data bytes hold 7 bits, so larger values are split, low bits first.

| Name   | Bytes     | Holds                                                                                               | Example                                                     |
| ------ | --------- | --------------------------------------------------------------------------------------------------- | ----------------------------------------------------------- |
| `u7`   | 1         | 0–127                                                                                               | 100 → `64`                                                  |
| `u14`  | 2         | 0–16383                                                                                             | 512 → `00 04`                                               |
| `s14`  | 2         | −8192–8191, sent as the value + 8192                                                                | −1 → `7F 3F`, 100 → `64 40`                                 |
| `u35`  | 5         | 0–4294967295                                                                                        | 1000000 → `40 04 3D 00 00`                                  |
| `str`  | n + 1     | Up to 63 ASCII characters, then `00`                                                                | "SETS" → `53 45 54 53 00`                                   |
| `pack` | n + ⌈n÷7⌉ | Raw bytes, in groups of up to 7. A byte before each group holds their top bits, bit 0 for the first | `00 7F 80 FF 01 02 03 84` → `0C 00 7F 00 7F 01 02 03 01 04` |
| `blob` | 2 + pack  | Length as `u14`, then `pack`                                                                        |                                                             |
| `crc`  | 5         | CRC-32 (as in zip files) of the raw bytes, as `u35`                                                 | "123456789" → `26 72 50 5F 0C`                              |

_Source:_ `C:md7_wire.h`, `C:md7_sysex.c:13-56`

### 6.4 Commands

| Cmd  | Name               | Request                                   | Reply, after the status                                                                                                                                    |
| ---- | ------------------ | ----------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `01` | `HELLO`            | `u7` protocol, `u14` your longest message | `u7` protocol; sound, display and motor board versions, 3 × `u7` each (`7F 7F 7F` unknown); `u14` capabilities; `u14` longest message; `u14` largest chunk |
| `02` | `PING`             | —                                         | —                                                                                                                                                          |
| `10` | `PARAM_GET`        | `u7` page, `u7` id                        | `u7` page, `u7` id, `s14` value                                                                                                                            |
| `11` | `PARAM_SET`        | `u7` page, `u7` id, `s14` value           | `u7` page, `u7` id, `s14` value in force                                                                                                                   |
| `12` | `PARAM_DUMP`       | `u7` page, `u7` first id                  | `u7` page, `u7` count, count × (`u7` id, `s14` value), `u7` next id (`7F` at the end)                                                                      |
| `18` | `SCREEN_SUBSCRIBE` | `u7` flags                                | —                                                                                                                                                          |
| `19` | `MODE_SET`         | `u7` mode                                 | `u7` mode                                                                                                                                                  |
| `20` | `CARD_INFO`        | —                                         | `u7` mounted, `u35` total KiB, `u35` free KiB, `u35` serial, `str` label                                                                                   |
| `21` | `LIST`             | `str` folder, `u14` first entry           | `u14` total, `u7` count, count × (`u7` 0 file or 1 folder, `u35` size, `u35` FAT date and time, `str` name)                                                |
| `22` | `HASH`             | `str` path                                | `pack` SHA-256, 32 bytes                                                                                                                                   |
| `23` | `READ`             | `str` path, `u35` offset, `u14` length    | `u35` offset, `blob` data, `crc`                                                                                                                           |
| `24` | `WRITE_BEGIN`      | `str` path, `u35` size, `pack` SHA-256    | —                                                                                                                                                          |
| `25` | `WRITE_CHUNK`      | `u35` offset, `blob` data, `crc`          | `u35` offset                                                                                                                                               |
| `26` | `WRITE_END`        | —                                         | —                                                                                                                                                          |
| `27` | `WRITE_ABORT`      | —                                         | —                                                                                                                                                          |
| `28` | `DELETE`           | `str` path                                | —                                                                                                                                                          |
| `29` | `RENAME`           | `str` from, `str` to                      | —                                                                                                                                                          |
| `2A` | `SYNC_BEGIN`       | —                                         | —                                                                                                                                                          |
| `2B` | `SYNC_END`         | —                                         | —                                                                                                                                                          |

| Notice | Name            | Payload                                                                                  |
| ------ | --------------- | ---------------------------------------------------------------------------------------- |
| `70`   | `PARAM_CHANGED` | `u7` page, `u7` id, `s14` value                                                          |
| `71`   | `SCREEN_STATE`  | `u7` mode, `u7` page, `u7` highlighted row (`7F` none), `blob` text on the screen, UTF-8 |
| `72`   | `SCREEN_TILE`   | `u14` frame, x, y, width and height, `u7` format, `blob` data, `crc`                     |
| `73`   | `CARD_CHANGED`  | `str` path, or empty for several files                                                   |
| `74`   | `SYNC_STATE`    | `u7` 0 ended, 1 active, 2 cancelled on the MD-7                                          |

**Capabilities** in `HELLO`'s reply, by bit: 0 read the card, 1 write the card, 2 parameters,
3 screen state, 4 screen pictures, 5 parameter pages 2 and 3. Current firmware reports all six,
`3F`. Check them before using a command.

Say hello, protocol 1, longest message 512:

```
F0 7D 4D 37 01 01 01 01 00 04 F7
```

The answer from firmware 1.0.1 on both boards:

```
F0 7D 4D 37 01 01 41 00 01 01 00 01 01 00 01 7F 7F 7F 3F 00 00 04 00 03 F7
```

| Bytes               | Meaning                                |
| ------------------- | -------------------------------------- |
| `01 41 00`          | Reply to sequence 1, `HELLO`, OK       |
| `01`                | Protocol 1                             |
| `01 00 01 01 00 01` | Sound board 1.0.1, display board 1.0.1 |
| `7F 7F 7F`          | Motor board, unknown                   |
| `3F 00`             | Capabilities: all six                  |
| `00 04`             | Longest message, 512 bytes             |
| `00 03`             | Largest chunk, 384 bytes               |

_Source:_ `C:md7_sysex.h:18-77`, `C:md7_sysex.c:88-126`, `C:midi_in.c:160-175`,
`C:md7_card.c:466-530`, `A:modes/host_req.c:119-236`

### 6.5 Parameters

A value out of range is brought into range, and the reply carries the value now in force. If the
MD-7 can't apply it at that moment, the reply carries the old one.

**Page 0, Free Play sound**

| Id  | Parameter                             | Range    | Id  | Parameter      | Range                                      |
| --- | ------------------------------------- | -------- | --- | -------------- | ------------------------------------------ |
| 0   | Pitch bend. Stays until set back to 0 | −127–127 | 8   | Attack         | 0–127                                      |
| 1   | Mod                                   | 0–127    | 9   | Decay          | 0–127                                      |
| 2   | Filter cutoff                         | 0–127    | 10  | Sustain        | 0–127                                      |
| 3   | Resonance                             | 0–127    | 11  | Release        | 0–127                                      |
| 4   | Filter envelope                       | 0–127    | 12  | Patch          | 0–359. Not while the sound browser is open |
| 5   | Key tracking                          | 0–127    | 13  | Octave         | −2–2. Only in Free Play                    |
| 6   | Filter type: LP12, LP24, BP, HP       | 0–3      | 14  | Arp tempo, BPM | 40–240                                     |
| 7   | Vibrato                               | 0–127    |     |                |                                            |

**Page 1, Settings**

| Id  | Parameter                             | Range |
| --- | ------------------------------------- | ----- |
| 0   | USB audio †. The sound board restarts | 0–1   |
| 1   | Dual out                              | 0–1   |
| 2   | LED brightness                        | 0–100 |
| 3   | Microphone gain                       | 0–100 |

**Page 2, MIDI / USB †**

| Id   | Parameter                                                            | Range |
| ---- | -------------------------------------------------------------------- | ----- |
| 0    | Bluetooth MIDI. Only while USB MIDI is off                           | 0–1   |
| 1    | USB MIDI. Only while Bluetooth is off. The sound board restarts      | 0–1   |
| 2    | Channel                                                              | 1–16  |
| 3, 5 | Disc feel, M0 and M1: 101 steps, 9 steps, free, spring, 24 clicks    | 0–4   |
| 4, 6 | Disc feature, M0 and M1: off, scroll, side scroll, pointer, MIDI CC7 | 0–4   |

**Page 3, volumes of the mode showing †**

| Id  | Parameter  | Range |
| --- | ---------- | ----- |
| 0   | Speaker    | 0–100 |
| 1   | Headphones | 0–100 |
| 2   | USB        | 0–100 |

**Page 4, Drum Looper (not in released firmware yet)**

| Id    | Parameter                                               | Range                                            |
| ----- | ------------------------------------------------------- | ------------------------------------------------ |
| 0–15  | Steps 1–16: which voices hit, bit 0 for the first voice | 0–127                                            |
| 16    | Playing                                                 | 0 paused, 1 playing                              |
| 17    | Tempo                                                   | 60–400 BPM                                       |
| 18–24 | Sound of voices 1–7                                     | 0–20 built-in drums, 258–359 samples on the card |
| 25–31 | Volume of voices 1–7                                    | 0–127                                            |
| 32–38 | Pan of voices 1–7                                       | 0–127, 64 is the centre                          |
| 39–45 | Pitch of voices 1–7                                     | −12 to 12                                        |
| 46    | Swing: the first step's share of each pair              | 50–75%, 50 is straight                           |

The MD-7 takes these only while it shows the Drum Looper, and only the steps while its sound menu is
open. Firmware without the page answers `not-found`. Swing came after the rest: firmware without it
ends the page at 45. At fast tempos the MD-7 plays less swing than is set, to leave its disc 50 ms
to reach the next step.

`PARAM_CHANGED` notices start after your first parameter request over USB, at most one every 20 ms.
A value you set isn't reported back to you.

| Example                                      | Bytes                                                            |
| -------------------------------------------- | ---------------------------------------------------------------- |
| Set mod (page 0, id 1) to 100                | `F0 7D 4D 37 01 04 11 00 01 64 40 F7`                            |
| Reply: 100 in force                          | `F0 7D 4D 37 01 04 51 00 00 01 64 40 F7`                         |
| Read the filter cutoff (page 0, id 2)        | `F0 7D 4D 37 01 05 10 00 02 F7`                                  |
| Reply: 127                                   | `F0 7D 4D 37 01 05 50 00 00 02 7F 40 F7`                         |
| Read all of page 3                           | `F0 7D 4D 37 01 06 12 03 00 F7`                                  |
| Reply: speaker 80, headphones 60, USB 100    | `F0 7D 4D 37 01 06 52 00 03 03 00 50 40 01 3C 40 02 64 40 7F F7` |
| Notice: the octave (page 0, id 13) is now −1 | `F0 7D 4D 37 01 00 70 00 0D 7F 3F F7`                            |

_Source:_ `P:275-325`, `A:modes/host_req.c:24-73,162-295`, `A:modes/host_params.c:31-173`,
`A:ui/ui_midi_page.h:26-43`

### 6.6 SD card

Reading works at any time. Changing the card needs a **sync**, during which the MD-7 stops its
samples and shows "Syncing…". Pressing a key on it cancels.

1. `SYNC_BEGIN`.
2. For each file, `WRITE_BEGIN` with its size and SHA-256, `WRITE_CHUNK`s in order, up to 384 bytes
   each, then `WRITE_END`. The file replaces the old one only if its SHA-256 matches.
3. `SYNC_END`. The MD-7 reads its sample list again.

- **Paths** are relative, separated by `/`, at most 63 ASCII characters, with no `..`, `\`, `:` or
  leading `/`. You can write files only in the card's root folder and in `SETS`.
- A file must leave at least 1 MiB free.
- Write `load_info.json` last, so a sync that stops half-way leaves the old one working.

Copying a 12-byte file, `KICK.WAV`:

| Step                              | Bytes                                                                                                                                                                              |
| --------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `SYNC_BEGIN`                      | `F0 7D 4D 37 01 05 2A F7`                                                                                                                                                          |
| Reply                             | `F0 7D 4D 37 01 05 6A 00 F7`                                                                                                                                                       |
| `WRITE_BEGIN`                     | `F0 7D 4D 37 01 06 24 4B 49 43 4B 2E 57 41 56 00 0C 00 00 00 00 50 61 60 7E 27 1F 58 6C 2D 76 4A 44 0B 25 39 4C 12 2C 6C 1C 45 69 34 4B 51 5D 03 12 7F 5D 0C 60 08 48 5F 2C 15 F7` |
| Reply                             | `F0 7D 4D 37 01 06 64 00 F7`                                                                                                                                                       |
| `WRITE_CHUNK`, offset 0, 12 bytes | `F0 7D 4D 37 01 07 25 00 00 00 00 00 0C 00 00 52 49 46 46 24 00 00 00 00 57 41 56 45 71 36 57 42 08 F7`                                                                            |
| Reply                             | `F0 7D 4D 37 01 07 65 00 00 00 00 00 00 F7`                                                                                                                                        |
| `WRITE_END`                       | `F0 7D 4D 37 01 08 26 F7`                                                                                                                                                          |
| Reply                             | `F0 7D 4D 37 01 08 66 00 F7`                                                                                                                                                       |
| `SYNC_END`                        | `F0 7D 4D 37 01 09 2B F7`                                                                                                                                                          |
| Reply                             | `F0 7D 4D 37 01 09 6B 00 F7`                                                                                                                                                       |

Taking the chunk apart: `00 00 00 00 00` offset 0; `0C 00` 12 bytes; `00 52 49 46 46 24 00 00` the
first seven, "RIFF$" and two zeros, after their top bits; `00 00 57 41 56 45` the last five, a zero
and "WAVE"; `71 36 57 42 08` the CRC.

Without `SYNC_BEGIN` the answer to `WRITE_BEGIN` is `F0 7D 4D 37 01 06 64 05 F7`, not syncing.

Listing the folder `SETS`, holding one 300-byte file, `A.JSON`, with its date shown here as 0:

```
F0 7D 4D 37 01 05 21 53 45 54 53 00 00 00 F7
F0 7D 4D 37 01 05 61 00 01 00 01 00 2C 02 00 00 00 00 00 00 00 00 41 2E 4A 53 4F 4E 00 F7
```

If the reply's total is more than you have received, ask again with the next entry number.

_Source:_ `C:md7_card.c:33-58,205-530`, `C:md7_card.h:21-22`, `C:md7_card_esp.c:69-96`

### 6.7 Screen mirror

`SCREEN_SUBSCRIBE` starts and stops it, over USB only. Its flags add up:

| Flag | You get                                                                  |
| ---- | ------------------------------------------------------------------------ |
| `01` | `SCREEN_STATE`: the mode, page and text on the screen                    |
| `02` | `SCREEN_TILE`s with pictures of the parts that change                    |
| `04` | `SCREEN_TILE`s describing what is drawn, which is quicker. Replaces `02` |
| `00` | Nothing: stops                                                           |

```
F0 7D 4D 37 01 06 18 03 F7      state and pictures
F0 7D 4D 37 01 06 58 00 F7      OK
```

The screen is 428 × 142 pixels. A gap in the frame numbers, or a wrong CRC, means a tile was lost:
subscribe again to get the whole screen. The tile formats are in the specification, §7.

_Source:_ `P:236-273`, `A:modes/host_req.c:130-160`

### 6.8 Changing mode

`MODE_SET` does what the Fn menu does.

| Mode | Name           | Mode | Name       |
| ---- | -------------- | ---- | ---------- |
| 0    | Free Play      | 5    | Turntable  |
| 2    | Drum Looper    | 6    | MIDI / USB |
| 3    | Beat & Sampler | 7    | Settings   |
| 4    | Sequencer      |      |            |

Mode 1, Chord, isn't in the Fn menu, so asking for it is answered with "not found". While the Fn menu
is open, or during a sync, calibration or diagnostics, the answer is "busy".

```
F0 7D 4D 37 01 0A 19 04 F7      go to the Sequencer
F0 7D 4D 37 01 0A 59 00 04 F7   OK
F0 7D 4D 37 01 0B 19 01 F7      go to Chord
F0 7D 4D 37 01 0B 59 07 F7      not found
```

_Source:_ `A:core/synthesizer_app.h:41-51`, `A:ui/ui_mode_nav.c:18-29,98-101`,
`A:modes/host_params.c:175-188`

### 6.9 Errors

| Status | Meaning                                         | Status | Meaning                                      |
| ------ | ----------------------------------------------- | ------ | -------------------------------------------- |
| `01`   | Unknown command                                 | `09`   | The card refused a read or write             |
| `02`   | Wrong length, or a value the message can't hold | `0A`   | The file received doesn't match its SHA-256  |
| `03`   | Wrong CRC                                       | `0B`   | Not supported by this firmware or connection |
| `04`   | Busy. Send the request again                    | `0C`   | A chunk isn't the next one                   |
| `05`   | Changing the card outside a sync                | `0D`   | The sync was cancelled on the MD-7           |
| `06`   | Path not allowed                                | `0E`   | Unknown protocol version                     |
| `07`   | No such file, folder, page, id or mode          | `0F`   | No SD card                                   |
| `08`   | Not enough space                                |        |                                              |

Command `2F` doesn't exist, so sending it as sequence 3 gets `F0 7D 4D 37 01 03 6F 01 F7`.

_Source:_ `C:md7_sysex.h:52-69`

## 7. Implementation chart

Model MD-7 · Firmware `main`, 2026-12-27 · Guide version 1.0

| Function             |                            | Transmitted         | Recognised | Remarks                                    |
| -------------------- | -------------------------- | ------------------- | ---------- | ------------------------------------------ |
| **Basic channel**    | Default                    | 1                   | 1          | Remembered                                 |
|                      | Changed                    | 1–16                | 1–16       | One for both                               |
| **Mode**             | Default                    | Mode 3              | Mode 3     | Omni off, poly                             |
|                      | Messages                   | X                   | X          |                                            |
|                      | Altered                    | —                   | —          |                                            |
| **Note number**      |                            | 36–96               | 0–127      | Beat & Sampler receives 60–72              |
|                      | True voice                 | —                   | 0–127      |                                            |
| **Velocity**         | Note on                    | O (100, 95, 40–120) | O          | Keys, arpeggiator, strum                   |
|                      | Note off                   | X                   | X          |                                            |
| **Aftertouch**       | Key                        | X                   | X          |                                            |
|                      | Channel                    | X                   | X          |                                            |
| **Pitch bend**       |                            | O                   | O          | ±2 semitones                               |
| **Control change**   | 0                          | O                   | O          | Bank Select                                |
|                      | 1                          | O                   | O          | Mod                                        |
|                      | 7                          | O \*1               | O          | Volume                                     |
|                      | 10, 11                     | X                   | O          | Pan, expression                            |
|                      | 64                         | X                   | O †        | Sustain                                    |
|                      | 71–75, 77, 79              | O                   | O          | Filter, envelope, vibrato                  |
|                      | 102–104                    | O                   | O          | Filter envelope, key tracking, filter type |
|                      | 105                        | O                   | X          | Velocity mirror                            |
|                      | 119                        | X                   | O          | State request                              |
| **Program change**   |                            | O 0–127             | O 0–127    | With CC0: patches 0–359                    |
|                      | True number                | —                   | 0–359      |                                            |
| **System exclusive** |                            | O                   | O          | Device Inquiry and the MD-7's own          |
| **System common**    | Song position              | X                   | X          |                                            |
|                      | Song select                | X                   | X          |                                            |
|                      | Tune request               | X                   | X          |                                            |
| **System real time** | Clock                      | O \*2               | O \*3      |                                            |
|                      | Start, Stop                | O \*2               | O \*3      |                                            |
|                      | Continue                   | X                   | O \*3      |                                            |
| **Aux messages**     | All sound off (120)        | X                   | O          |                                            |
|                      | Reset controllers (121)    | X                   | O †        |                                            |
|                      | Local on/off (122)         | X                   | X          |                                            |
|                      | All notes off (123)        | O                   | O          |                                            |
|                      | Omni, mono, poly (124–127) | X                   | X          |                                            |
|                      | Active Sensing             | X                   | X          |                                            |
|                      | System Reset               | X                   | X          |                                            |

O: yes. X: no. **†** Read from source, not tried on a unit.
\*1 Only from a disc set to MIDI CC7. \*2 With MIDI Clock on Send. \*3 With MIDI Clock on External.
Channel messages other than notes, CC120 and CC123 are recognised in Free Play only.
