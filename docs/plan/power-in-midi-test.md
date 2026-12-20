# Test plan: MIDI over the Power In port

Status: plan, 2026-12-19. Nothing is built yet.

## 1. What we want to know

Can one cable in **Power In** both power the MD-7 and connect it to the editor? Today Power In
reaches Board A (display), which only offers a serial console there. MIDI lives on Board C (sound),
behind the Data port.

The test answers three questions, in this order:

1. Can Board A appear as a MIDI device, and can we always get back to flashing it?
2. Can SysEx pass through Board A to Board C and back without losing anything?
3. Is it fast and steady enough to use while the MD-7 is being played?

Powering the MD-7 from the Data port is out of scope: it needs a hardware change.

## 2. How it works

```
Computer ── Power In ── Board A ── UART, 460800 baud ── Board C ── SD card, sound
                        (new: USB MIDI)                 (existing SysEx handler)
```

- **Board A is a relay.** It passes complete SysEx messages to Board C in pieces and returns the
  replies. Board C stays the only place that understands the protocol, including requests it then
  forwards to Board A (parameters, screen).
- **MIDI starts on a console command, for one boot only.** A power cycle always brings the normal
  console back, so a faulty test build can be reflashed the usual way.
- The ESP32-S3 has one internal USB PHY, shared by the serial console and USB MIDI. Starting MIDI
  therefore ends the console session until the next power cycle.

### Expected speed

The UART carries at most 46 KB/s. A 384-byte chunk becomes roughly 480 bytes after SysEx packing and
UART framing, so the best case is **about 36 KB/s of file data**. The Data port manages 120–160 KB/s
([sysex-sync.md](sysex-sync.md) §4.4). A 20 MB set would take about 9 minutes instead of 2½.

## 3. Before starting

- Branch all three firmware repositories from the current `main`, which has the SysEx card commands
  and the screen mirror. Use new worktrees and the branch name `spike/power-in-midi`.
- Build Board A with its existing `sdkconfig`; a fresh one lacks a font the build needs.
- Confirm each board by chip ID before flashing it. Port numbers follow the computer's socket.
- Read back and keep the current flash contents of Boards A and C.
- Use a spare SD card, since the speed test writes and deletes a file.
- Find out whether Board A's BOOT and RESET buttons can be reached. Stage 2 depends on it.

Have ready: the Mac, two USB-C data cables, a 5 V 2 A supply, and a USB power meter if available.

## 4. Stages

Stop at the first stage that fails.

### Stage 0: baseline, no new code

Power the MD-7 from the Mac through Power In, with the Data port connected for MIDI.

| Check                                                            | Record                           |
| ---------------------------------------------------------------- | -------------------------------- |
| Loud drum loop, both discs moving, LEDs at 100 %, for 10 minutes | Any restart; peak current        |
| `test/hw/sysex_bench.swift` over the Data port                   | Speeds and PING times to compare |
| Console `mem` and `lk?` on Board A                               | Free memory, UART error count    |

**Pass:** no restarts. If the Mac can't power it under load, one cable won't work on that port.

### Stage 1: Board A appears as a MIDI device

Firmware, Board A only:

- Add `espressif/esp_tinyusb`, pinned to the version Board C uses, with one MIDI interface.
- Add the console command `umd1`. It closes the console driver and starts USB MIDI for this boot.
- Name the port `MD-7 Power In` and give it its own test product ID, so it can't be mistaken for
  Board C.
- At the start of `app_main`, give the USB PHY back to the serial console before opening it. A
  software restart may not do this by itself. Board C already does the same when it leaves USB
  audio mode.
- Make every log call safe once the console is closed, so nothing blocks.
- Answer MIDI Device Inquiry on Board A itself. This proves both directions before Board C is
  involved.

| Check                                        | Pass                                             |
| -------------------------------------------- | ------------------------------------------------ |
| `umd1`, then look in Audio MIDI Setup        | `MD-7 Power In` appears within 5 seconds         |
| Send Device Inquiry 100 times                | 100 replies                                      |
| Play, change modes and turn discs meanwhile  | No restart, freeze or slower screen              |
| Free internal memory after MIDI starts       | At least 30 KB free, steady over 10 minutes      |
| Power cycle, then flash Board A, three times | The console returns and flashing works each time |
| Restart by software while MIDI is on         | The console returns without a power cycle        |

### Stage 2: flashing if MIDI were always on

A released version would start MIDI at every boot, so the serial port would not be there for the
flasher. Test the ways back **while MIDI is still one-boot only**:

1. A SysEx command that switches Board A back to the serial console, then flash normally.
2. BOOT and RESET on Board A, then flash, with MIDI running when the buttons are pressed.
3. Mach Devices' browser flasher, using each route.

**Pass:** route 2 works, plus one that needs no buttons. **Don't flash a build that starts MIDI by
itself until route 2 has worked on this unit.** Without it, a faulty build could lock us out.

### Stage 3: SysEx through to Board C

Firmware:

- **Protocol:** two commands, one per direction, each carrying a piece of a message with first/last
  flags and a counter, like `CMD_HOST_RSP_PART`. IDs `0x9A` and `0x9B` look free; check the open
  pull requests before using them.
- **Board A:** USB input goes into a buffer from TinyUSB's own task only. Reading it from another
  task lost packets on Board C (sysex-sync.md §4.4). A relay task sends the pieces, letting notes
  and disc movements go between them.
- **Board C:** add a third MIDI source next to USB and BLE, with its own SysEx session. The code
  assumes two sources in several places (`s_sysex_session[2]`, `s_editor[2]`,
  `host = source ? 1 : 0`). Screen notices also go only to the USB host today.
- **Board C:** collect pieces in a 4 KB buffer, not the existing queue. Its 8 slots would overflow,
  since one full message takes 5 pieces and the speed test has up to 4 messages in flight.
- Both ends check lengths and the counter, and drop the whole message if a piece is missing.
- **Host tests:** split and rejoin at every length from 1 to 512 bytes; missing, repeated,
  out-of-order and oversized pieces.
- **Speed test tool:** add an option to choose the port by name. It picks the first one containing
  "MD-7", which is ambiguous with both ports connected.

| Check                                      | Pass                                               |
| ------------------------------------------ | -------------------------------------------------- |
| HELLO                                      | Correct versions and capabilities for A and C      |
| 1,000 PINGs                                | All answered; median under 5 ms, worst under 30 ms |
| A parameter read (Board A → C → A → C → A) | Correct answer, 100 out of 100                     |
| 3 MB read and write, 1, 2 and 4 in flight  | Contents match by SHA-256; no lost messages        |
| File data speed                            | At least 25 KB/s each way                          |
| Unplug during a write, then reconnect      | The sync ends cleanly; no partial file on the card |

### Stage 4: real use

| Check                                                   | Pass                                        |
| ------------------------------------------------------- | ------------------------------------------- |
| Play keys and run a drum loop during a file **read**    | No stuck or missing notes; no audible delay |
| UART error count (`lk?` method, read before and after)  | No increase over the baseline               |
| Screen mirror over Power In for 10 minutes              | Usable; notes still take priority           |
| Data port and Power In both connected, messages on both | Replies go only to the port that asked      |
| USB audio on the Data port, editor traffic on Power In  | Both work for 10 minutes                    |
| Stage 0's load test on one cable, MIDI running          | No restarts                                 |
| The same on a charger, a USB-A port and a hub           | Record which work; the charger must         |

For the USB audio check, power the MD-7 from a source that can supply 3 A and use a small headset.
The MD-7 may draw 2 A itself and pass up to 1 A on to the device in the Data port.

The console is closed while MIDI runs, so Stage 4 needs another way to read the UART error count. A
test-only SysEx reply from Board A is enough.

## 5. Decision

| Result                       | What next                                                                        |
| ---------------------------- | -------------------------------------------------------------------------------- |
| All stages pass              | Propose it to the firmware's owner, with the numbers and a setting to turn it on |
| Stage 3 works but is slow    | Offer it for editing only, and keep file sync on the Data port                   |
| Notes are delayed or lost    | Try a faster UART (921600 baud) as a separate test, then repeat Stages 3 and 4   |
| Flashing can't be made safe  | Stop, or keep MIDI as a one-boot option the user turns on                        |
| Board A runs short of memory | Stop, and report what would need to shrink                                       |

A released version would also need things this test leaves out: notes and controllers over Power In,
a serial port alongside MIDI, a properly assigned USB product ID, and the editor recognising the new
port name (`src/lib/midi/midi-access.ts`).

## 6. Who does what

- **Claude:** firmware, host tests, speed test changes and the results table.
- **At the MD-7:** power cycles, cables, BOOT and RESET, playing during Stage 4 and listening.
- **Mach Devices:** whether BOOT and RESET are reachable on a finished unit, and the merge decision.

Nothing is pushed or proposed upstream until the results are in.
