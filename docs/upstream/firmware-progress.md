# Firmware progress

Status: 2027-01-01 for what is released; the tables below date from 2026-12-09. What has changed upstream since the commits `docs/reference/` cites
(sound engine `a169f97`), and what it means for the editor. The request that started it is
[moriarty486/md7_sound_engine_amy#1](https://github.com/moriarty486/md7_sound_engine_amy/issues/1)
(`firmware-editor-support-issue.md`). We have write access to all four firmware repos (sound
engine, protocol, display and motor). We open pull requests; the owner merges them.

**Merged is not released.** A unit runs whatever firmware it was last flashed with. The first public
release with this work is [1.0.1](https://github.com/moriarty486/md7_firmware/releases/tag/v1.0.1)
(2026-12-25), installed from [Mach Devices' updater](https://machdevices.com/pages/firmware-update).
Its images are stamped display `a05e1a3c` and sound engine `925ef56`, both with uncommitted changes.
Those commits include every pull request we had merged by 2026-12-20: sound engine #2 to #18 and
display #1 to #10, with protocol #1 to #9. Edited patches on the card
([`../plan/edited-patch-on-device.md`](../plan/edited-patch-on-device.md)) aren't in it. The images
were checked by their stamps and text, not yet run on a unit. The editor keeps its warnings for
older firmware, which owners may still have.

[1.0.3](https://github.com/moriarty486/md7_firmware/releases/tag/v1.0.3) (2026-12-30) is the current
release, and what new units ship with. Merged since, and due in the next release:

- MIDI over Power In (protocol #10, display #12, sound engine #19), merged 2026-12-30.
- The Drum Looper's parameter page (protocol #11, display #13, sound engine #20), merged 2026-12-30.
- The Drum Looper's swing (protocol #12, display #14, sound engine #21), merged 2027-01-01.

The next public release will be 1.0.5; there is no public 1.0.4. The firmware's owner confirmed this on
2027-01-01, and that the Power In port keeps its USB name, `MD-7 MIDI + HID (Power In)`, which
`src/lib/midi/detect.ts` already takes for USB. When 1.0.5 is out, take "not released yet" off the
README's firmware table, and change the connection help (`help.cable` in the locale files), which still
says not to use Power In.

## Merged into the sound engine `main`

| Change                                                                                                                                                   | PR                                                               | Ref 09 bug | Editor impact once released                                                                        |
| -------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------- | ---------- | -------------------------------------------------------------------------------------------------- |
| `CMD_MIDI_CC` handled: the MIDI page's "MIDI CC7" disc feature sends CC7                                                                                 | [#2](https://github.com/moriarty486/md7_sound_engine_amy/pull/2) | 1          | The monitor's "CC7 is not sent" limitation (v1-spec §8) no longer applies                          |
| Mic ring buffer holds int16: takes are no longer truncated to their low byte                                                                             | [#2](https://github.com/moriarty486/md7_sound_engine_amy/pull/2) | 4          | `MIC_TAKE_*` files from new firmware are usable samples                                            |
| USB serial is `MD7-` + the factory MAC instead of `MD7-0001` on every unit                                                                               | [#2](https://github.com/moriarty486/md7_sound_engine_amy/pull/2) | 11         | Two units on one computer can be told apart                                                        |
| AMY plays `WAVE_FORMAT_EXTENSIBLE` files holding 16-bit PCM                                                                                              | [#2](https://github.com/moriarty486/md7_sound_engine_amy/pull/2) | 10 (part)  | The `wav.extensible` error can become a warning for 16-bit PCM; 24-bit and float stay errors       |
| Removed two components that pointed at the author's machine                                                                                              | [#3](https://github.com/moriarty486/md7_sound_engine_amy/pull/3) | —          | Anyone can build the firmware (ESP-IDF v5.5.3, `md7_protocol` checked out alongside)               |
| **MIDI input** on USB and BLE: parsed on Board C and forwarded to Board A as `CMD_MIDI_IN`. Board C answers **Device Inquiry** with its firmware version | [#4](https://github.com/moriarty486/md7_sound_engine_amy/pull/4) | —          | Nothing yet: Board A ignores `CMD_MIDI_IN` until it handles it. Device Inquiry needs SysEx (below) |
| USB MIDI out sends event packets, so no stray byte goes out before each message                                                                          | [#4](https://github.com/moriarty486/md7_sound_engine_amy/pull/4) | 12         | Notes and CCs from the unit arrive clean; the MIDI monitor sees no junk byte                       |
| Proposed MIDI implementation for Board A (`doc/midi_implementation.md`)                                                                                  | [#5](https://github.com/moriarty486/md7_sound_engine_amy/pull/5) | —          | A plan, not code: Board A work is the owner's                                                      |

#2 and #3 merged on 2026-12-07 (merge commits `ca129de`, `50b1d90`), #4 and #5 on 2026-12-09
(`b40ebb4`, `f29b0da`).

The conformance harness pins `b40ebb4` (`conformance/fetch.sh`). The only rule that moved for the
code it compiles is the extensible one: the firmware now plays `bad/EXTENSIBLE.wav`. The editor
still refuses it on purpose, since released firmware plays it silent, and `STRICTER_THAN_FIRMWARE`
in `conformance/conformance.test.ts` records that. When the editor can tell new firmware apart, the
error becomes a warning for 16-bit PCM and that entry goes.

## Open

All four below were merged on 2026-12-10; see [`../plan/gated-tabs.md`](../plan/gated-tabs.md) for
what that unblocks.

| Change                                                                                                               | PR                                                                   | State                                                                                                                           |
| -------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| `CMD_MIDI_IN` (`0x8F`, Board C → A: source + 1–3 MIDI bytes)                                                         | [md7_protocol#1](https://github.com/moriarty486/md7_protocol/pull/1) | In review. Sound engine #4 is merged and uses it, so sound engine `main` doesn't build against protocol `main` until this lands |
| Pitch bend, vibrato and octave shift sent to AMY in octaves, not semitones (ref 09 bug 3). Not tried on hardware     | [#6](https://github.com/moriarty486/md7_sound_engine_amy/pull/6)     | In review                                                                                                                       |
| BLE-MIDI characteristic declares Notify. Not tried on hardware                                                       | [#7](https://github.com/moriarty486/md7_sound_engine_amy/pull/7)     | In review                                                                                                                       |
| Board A acts on `CMD_MIDI_IN` in Free Play (Phase 1 of sound engine #5). Needs md7_protocol#1. Not tried on hardware | [md7_display#1](https://github.com/moriarty486/md7_display/pull/1)   | In review                                                                                                                       |

### What sound engine #4 and #5 give the editor

- **Detection and version.** A Device Inquiry (`F0 7E 7F 06 01 F7`) gets an Identity Reply:
  manufacturer `7D` (development ID, placeholder), family `4D 37`, model `01 00`, then Board C's
  version as three bytes. This is SysEx, so the editor needs Web MIDI with `sysex: true`,
  which it has asked for on connect since 2026-12-14. Without it, the port name still identifies an MD-7.
- **Live sound editing without SysEx**, once Board A implements Phase 1–2 of sound engine #5
  (Phase 1 is in review, md7_display#1):
  - Patch select: Bank Select CC0 (0 Juno, 1 DX7, 2 piano/amyboard/user slots) + Program Change.
  - The twelve Free Play roles on CCs: 1 MOD, 74 cutoff, 71 resonance, 102 filter env, 103 key
    tracking, 104 filter type (zones of 32), 77 vibrato, 73/75/79/72 ADSR. Pitch bend and CC64
    as usual.
  - Read-back: CC119 asks for the current state, which comes back as the same CCs and Program
    Change; knob changes on the device are echoed as CCs.
- **To settle with the owner:** the CC1 velocity mirror Board C sends with every note clashes
  with MOD on CC1 (sound engine #5, §4).

These map onto the gated screens in `docs/v1-spec.md` §9: Sound and Patch select need sound engine #4 and
Board A's Phase 1; showing real values needs Phase 2. Effects, Settings and Patterns still need
firmware features nobody has started (ref 09, "Firmware prerequisites").

## Backlog: needs firmware

Added 2026-12-14. The aim is that working with the samples on the MD-7 is seamless: no card to
take out, and as few steps as possible.

- **USB drive mode:** built as a test and parked, replaced by sync over SysEx.
- **Sync over SysEx:** the card commands and editor sync are merged (see
  [`../plan/sysex-sync.md`](../plan/sysex-sync.md)).
- **MIDI gaps** (clock, more modes, effects and more): see
  [`../reference/10-midi-implementation.md`](../reference/10-midi-implementation.md) §5.

## Building and testing the firmware locally

Install ESP-IDF v5.5.3 (Espressif's default location is `~/esp/esp-idf`) and clone
`md7_protocol` next to `md7_sound_engine_amy`. Until md7_protocol#1 is merged, check out its
branch (`feat/midi-in` on the `benny-sparra` fork) in `md7_protocol`, or the build fails on
`CMD_MIDI_IN`. Then, from the sound engine folder:

```bash
. ~/esp/esp-idf/export.sh && idf.py set-target esp32s3 && idf.py build
```

```bash
make -C test/host
```

The second runs the host tests sound engine #4 adds for the MIDI parser (AddressSanitizer and UBSan, no
hardware).
