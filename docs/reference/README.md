# MD-7 reference docs (for building the browser editor)

Researched 2026-12-01 from:

- https://github.com/moriarty486/md7_display: Board A, UI master (ESP32-S3)
- https://github.com/moriarty486/md7_foc: Board B, motor discs (ESP32)
- https://github.com/moriarty486/md7_sound_engine_amy: Board C, AMY audio, USB/BLE MIDI (ESP32-S3)
- https://github.com/moriarty486/md7_protocol: shared inter-board protocol header
- https://machdevices.com (store, specification, firmware flasher, manual)

All repos were cloned at their HEAD on 2026-12-01 (shallow). `file:line` citations refer to those
commits: display `a58eecc`, foc `f144708`, sound engine `a169f97`, protocol `03ad6a7`.

Exception: sections 4 (Sequencer) and 5 (Drum Looper) of doc 05 were updated on 2026-12-27 to
display `39b57053` (protocol `114a790`), with the related NVS keys, editor notes and MIDI clock
details. Everything else in those docs still describes the older commits unless it says otherwise.

**Names since firmware 1.0.5** (display `5d9a887c`). The Fn menu calls the Free Play mode
**Synthesizer** (`main/ui/ui_mode_nav.c:98-101`). These docs keep "Free Play", which is still the name
in the source and of the mode's first disc mode. Some Settings rows were renamed too: see doc 05
section 10.

| Doc                                                                      | Contents                                                                                                                     |
| ------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------- |
| [01-product-and-hardware.md](01-product-and-hardware.md)                 | Product, marketing claims, hardware spec, ports, modes and controls, firmware flasher                                        |
| [02-external-interfaces.md](02-external-interfaces.md)                   | **USB-MIDI / BLE-MIDI / HID** (output-only), what MIDI is sent, Board A USB serial console                                   |
| [03-internal-uart-protocol.md](03-internal-uart-protocol.md)             | Inter-board UART framing and every command, param IDs, enums                                                                 |
| [04-board-c-sound-engine.md](04-board-c-sound-engine.md)                 | AMY engine: command handlers, param scaling, patch bank, synth allocation, effects, AMY wire/SysEx format                    |
| [05-board-a-modes-and-parameters.md](05-board-a-modes-and-parameters.md) | Every mode and every user parameter (range, default, wire command, persistence), Board A NVS keys, patch name list           |
| [06-board-c-storage-sd-nvs.md](06-board-c-storage-sd-nvs.md)             | SD layout, `load_info.json` schema, WAV constraints, Board C NVS                                                             |
| [07-board-b-motor-knobs.md](07-board-b-motor-knobs.md)                   | Haptic disc modes, motor commands and telemetry, knob table, calibration                                                     |
| [08-factory-patches.md](08-factory-patches.md)                           | Juno and DX7 factory patch sources and parameters, what the firmware's AMY strings keep and drop                             |
| [09-editor-feasibility.md](09-editor-feasibility.md)                     | **Start here.** What an editor can do today, transport options, firmware prerequisites, bug list                             |
| [10-midi-implementation.md](10-midi-implementation.md)                   | Audit of the firmware's MIDI on 2026-12-27: chart, what each mode does, SysEx state, what has been tried and the ranked gaps |

The [MIDI implementation guide](../midi-implementation-guide.md) is the version of doc 10 for players
and developers.

## Key facts at a glance

- No MIDI input, no SysEx and no CC parameter control exist in current firmware. MIDI out is
  notes plus CC1 (velocity mirror), and CC7 is advertised but broken. Upstream work since then
  (CC7 and three other fixes merged; MIDI input in review) is tracked in
  [`../upstream/firmware-progress.md`](../upstream/firmware-progress.md).
  MIDI input, clock, transport and SysEx have since been added: see doc 10.
- USB-MIDI device: VID `0x303A` PID `0x4D37`, product "MD-7 MIDI + HID". BLE name "MD-7 MIDI".
- Board A exposes a USB-Serial-JTAG text console (`303A:1001`) on the Power-In port, reachable via Web Serial.
- 258 factory patches (0–127 Juno-106, 128–255 DX7, 256 piano, 257 amyboard) plus user WAV slots 258–359.
- Persistent state: SD `load_info.json` (kits/slots), plus NVS settings and, since display
  `c20616e0`, the Sequencer and Drum Looper. Free Play sound tweaks are not saved.

Note: docs 04–07 were written by research subagents and spot-checked, not line-by-line verified.
Where the code and the header comments disagree, the docs follow the code.
