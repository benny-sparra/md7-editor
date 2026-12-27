# 09 — Editor feasibility and what's missing

This doc pulls together docs 01–07 to answer one question: what can a browser editor
(in the spirit of the FM1 web editor) do with the MD-7 firmware as it stands
(commits cloned 2026-12-01), and what would have to change?

## TL;DR

> **Update 2026-12-07:** four of the bugs below are fixed on the sound engine's `main`, MIDI
> input with a Device Inquiry reply is in review, and a CC map for Board A is proposed (option B
> below). See [`../upstream/firmware-progress.md`](../upstream/firmware-progress.md). The rest of
> this page describes the firmware as cloned on 2026-12-01.

- **Today there is no remote parameter interface.** USB-MIDI and BLE-MIDI are output-only
  (notes plus CC1). There is no SysEx, no MIDI input, no CC map and no patch dump
  (doc 02).
- **There is little persistent "patch" state to edit.** Most sound edits are runtime-only and
  global, and the device never reads them back (docs 04, 05):
  - Free Play's 12 M1 parameters are sent as raw 0..127 and never saved.
  - The FX parameters (`PARAM_FX_*`) are dropped by Board C.
- **Some state is persistent and an editor could read or write it:**
  - **SD card**: `load_info.json` (13-key kit, user slots 258–359 with file, trim and pitch)
    and the WAVs themselves (doc 06). A browser can edit these today by mounting the card
    and using the File System Access API. No firmware change is needed.
  - **Sequencer and Drum Looper** (since display `c20616e0`): saved in Board A NVS as
    `synth/seq1` and `synth/loop1`. No command reads or writes them (doc 05 §4.6, §5.4).
  - **NVS settings**: Board A `synth`/`md7midi`, Board C `md7_midi`/`system`, Board B
    `motor_cal` (docs 05, 06, 07). These are only reachable through the on-device UI.
- **Two candidate live transports already exist in hardware or software:**
  1. **Web MIDI to Board C** (USB Data port, or BLE). This needs firmware to parse incoming
     MIDI. AMY's SysEx wire-message handler (`F0 00 03 45 <ASCII AMY message> F7`,
     `amy_midi.c:225`) is already compiled in but nothing feeds it (doc 04 §13). Wiring
     `tud_midi_stream_read` and BLE writes into `convert_midi_bytes_to_messages()` would let an
     editor drive AMY synths directly. That would bypass Board A, so the UI would not reflect
     changes, and the role clash with USB-audio host mode remains.
  2. **Web Serial to Board A** (USB Power-In port, ESP32-S3 USB-Serial-JTAG `303A:1001`). A
     text console is already live (doc 02 §6), but it only simulates key and button presses
     and dumps logs. Board A is the UI master and owns nearly all state, and it already relays
     everything to B and C. Adding a small `get/set/dump` command set here is the cleanest way
     to keep the device UI and the editor in sync.

## Recommended direction (for discussion with the firmware author)

| Option                            | Transport                 | Firmware work                                                                                                                          | Pros                                                                                                                       | Cons                                                                                     |
| --------------------------------- | ------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| A. Board A serial editor protocol | Web Serial, Power-In port | New line or framed commands in `synthesizer_app.c` console task (24-char buffer must grow); expose param get/set and pattern dump/load | Single source of truth (Board A); UI stays in sync; no USB role conflict; works with Chrome/Edge like the existing flasher | Not MIDI; Chromium-only; sound edits still need persistence                              |
| B. MD-7 SysEx over USB/BLE MIDI   | Web MIDI, Data port / BLE | Board C parses MIDI in, forwards a new C→A "remote param" command so Board A updates its state; define a manufacturer SysEx format     | Standard MIDI; DAWs can use it too; Web MIDI is wider than Web Serial                                                      | Data port is lost in USB-audio mode; two boards to change; BLE path needs writes handled |
| C. AMY SysEx passthrough          | Web MIDI                  | Minimal: feed MIDI-in into AMY's existing parser and route its replies to USB/BLE                                                      | Very little code; full AMY expressiveness (`v`,`f`,`F`,`R`,`A`,`h`,`k`,`M`,`x`…)                                           | Device UI becomes out of sync; no persistence; easy to break voice/osc budgets           |
| D. Offline SD editor              | File System Access API    | None                                                                                                                                   | Works today for kits, slot trim/pitch and WAV prep                                                                         | No synth or sequencer data; card must be removed                                         |

A pragmatic plan: build **D first**, since it needs no firmware. In parallel, propose **A**
(or B) upstream, together with the persistence features below.

## Firmware prerequisites for a "real" patch editor

1. **Per-patch user parameters.** Store Free Play's FILT/RES/ENV/KBD/TYPE/MOD/VIB/ADSR per patch,
   or as "user patches", and add a read-back command. They are global overrides today (doc 04 §3,
   doc 05).
2. **Effects.** Implement `PARAM_FX_*` on Board C (AMY reverb `h`, chorus `k`, echo `M`, EQ `x`).
   They are silently dropped today.
3. **Sequencer and looper transfer.** Both are saved to NVS since display `c20616e0`, one of each.
   Add commands to read and write them, and SD files for keeping more than one. The data model is in
   doc 05: 4 tracks, up to 2376 steps × 13 events. The sequencer's 10 KB save can truncate (§4.6).
4. **Arp.** `PARAM_ARP_MODE`/`OCTAVES` are never sent. Free Play's arp is only a BPM wheel.
5. **Knob feel.** Make the detent strength, click amplitude, spring and damping constants
   runtime-settable (doc 07 §8). They are compile-time `#define`s today.

## Bugs and discrepancies found (worth reporting upstream)

| #   | Where                       | Issue                                                                                                                            | Doc      | Status                                                                                     |
| --- | --------------------------- | -------------------------------------------------------------------------------------------------------------------------------- | -------- | ------------------------------------------------------------------------------------------ |
| 1   | Board C `uart_slave_c.c`    | `CMD_MIDI_CC` (0x62) has no handler, so the MIDI-page "CC7" knob feature sends nothing despite manual/spec                       | 02       | Fixed on `main` (sound engine #2)                                                          |
| 2   | Board C                     | `CMD_SET_PARAM` 0x01–0x05 (FX) ignored; reverb/echo stuck at 0                                                                   | 04       | Open (rechecked 2026-12-07)                                                                |
| 3   | Board C `amy_bridge.cpp`    | Pitch bend written in semitones, AMY expects octaves (possible ×12 error), needs testing on hardware                             | 04       | Fix in review ([#6](https://github.com/moriarty486/md7_sound_engine_amy/pull/6)), untested |
| 4   | Board C `mic_recorder.c:29` | int16 samples in a `uint8_t*` ring buffer, so recordings may be corrupt                                                          | 04/06    | Fixed on `main` (sound engine #2)                                                          |
| 5   | Protocol header             | `CMD_SET_BPM` sent little-endian vs header "hi, lo"; several reply lengths differ from header comments                           | 03/04/05 | Not rechecked                                                                              |
| 6   | Board C                     | `CMD_SELECT_PRESET`, `CMD_PLAY_CHORD`, `CMD_LOOPER_CTL` unhandled; `SET_MUTE` stored but unused                                  | 04       | Not rechecked                                                                              |
| 7   | Board B                     | HAPTIC_CLICKS / FINE_DETENT only on M0, so MIDI page "Clicks 24" on M1 gives free spin                                           | 07       | Not rechecked                                                                              |
| 8   | Board A                     | Chord mode unreachable; Effects / Motor-assign pages are placeholders                                                            | 05       | Not rechecked                                                                              |
| 9   | Board A                     | MIDI knob-PC actions not loaded at boot until MIDI page opened; Settings LED hints off-by-row; keys always vel 100               | 05       | Not rechecked                                                                              |
| 10  | Board C                     | WAVE_FORMAT_EXTENSIBLE WAVs probe OK but play silent; `load_info.json` format fields not re-measured                             | 06       | 16-bit PCM extensible fixed on `main` (sound engine #2); format fields open                |
| 11  | USB descriptor              | Serial string hard-coded `MD7-0001`, so two units on one host can't be told apart                                                | 02       | Fixed on `main` (sound engine #2)                                                          |
| 12  | Board C `usb_midi_dev.c`    | Event packets passed to `tud_midi_stream_write()`, so a stray CIN byte goes out before every USB MIDI message (found 2026-12-07) | 02       | Fixed on `main` (sound engine #4)                                                          |

## Editor-ready data (no firmware needed)

- Patch names 0–257 (doc 05 Appendix A) for a patch browser/librarian UI.
- `load_info.json` schema and WAV constraints (doc 06), enough for an offline kit/sample manager.
- USB/BLE identifiers for device detection (doc 02).
- Full parameter list with ranges and scaling (docs 03–05), enough to design the editor UI ahead of
  firmware support.
