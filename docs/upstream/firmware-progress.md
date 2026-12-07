# Firmware progress

Status: 2026-12-07. What has changed upstream since the commits `docs/reference/` cites
(sound engine `a169f97`), and what it means for the editor. The request that started it is
[moriarty486/md7_sound_engine_amy#1](https://github.com/moriarty486/md7_sound_engine_amy/issues/1)
(`firmware-editor-support-issue.md`). We have write access to the sound engine (Board C) repo;
the protocol, display (Board A) and motor (Board B) repos are read-only, so changes there go
through forks or the owner.

**Merged is not released.** A unit runs whatever firmware it was last flashed with, and none of
these changes is known to be in a published firmware yet. The editor keeps its warnings for the
old behaviour until it can tell which firmware a unit runs (Device Inquiry, below).

## Merged into the sound engine `main`

| Change                                                                       | PR                                                               | Ref 09 bug | Editor impact once released                                                                  |
| ---------------------------------------------------------------------------- | ---------------------------------------------------------------- | ---------- | -------------------------------------------------------------------------------------------- |
| `CMD_MIDI_CC` handled: the MIDI page's "MIDI CC7" disc feature sends CC7     | [#2](https://github.com/moriarty486/md7_sound_engine_amy/pull/2) | 1          | The monitor's "CC7 is not sent" limitation (v1-spec §8) no longer applies                    |
| Mic ring buffer holds int16: takes are no longer truncated to their low byte | [#2](https://github.com/moriarty486/md7_sound_engine_amy/pull/2) | 4          | `MIC_TAKE_*` files from new firmware are usable samples                                      |
| USB serial is `MD7-` + the factory MAC instead of `MD7-0001` on every unit   | [#2](https://github.com/moriarty486/md7_sound_engine_amy/pull/2) | 11         | Two units on one computer can be told apart                                                  |
| AMY plays `WAVE_FORMAT_EXTENSIBLE` files holding 16-bit PCM                  | [#2](https://github.com/moriarty486/md7_sound_engine_amy/pull/2) | 10 (part)  | The `wav.extensible` error can become a warning for 16-bit PCM; 24-bit and float stay errors |
| Removed two components that pointed at the author's machine                  | [#3](https://github.com/moriarty486/md7_sound_engine_amy/pull/3) | —          | Anyone can build the firmware (ESP-IDF v5.5.3, `md7_protocol` checked out alongside)         |

Both merged on 2026-12-07 (merge commits `ca129de`, `50b1d90`). The conformance harness still
pins `a169f97`; moving the pin to `ca129de` flips the extensible verdict in
`src/lib/wav/md7-compat.test.ts` and the `brokenCard()` expectations, which is the point at which
the editor rule above changes.

## Open

| Change                                                                                                                                                                                                 | PR                                                                   | State                                  |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------- | -------------------------------------- |
| `CMD_MIDI_IN` (`0x8F`, Board C → A: source + 1–3 MIDI bytes)                                                                                                                                           | [md7_protocol#1](https://github.com/moriarty486/md7_protocol/pull/1) | In review; merge first                 |
| **MIDI input** on USB and BLE: parsed on Board C and forwarded to Board A. Board C answers **Device Inquiry** with its firmware version. USB MIDI out no longer sends a stray byte before each message | [#4](https://github.com/moriarty486/md7_sound_engine_amy/pull/4)     | In review; needs md7_protocol#1        |
| Proposed MIDI implementation for Board A (`doc/midi_implementation.md`)                                                                                                                                | [#5](https://github.com/moriarty486/md7_sound_engine_amy/pull/5)     | In review; Board A work is the owner's |

### What sound engine #4 and #5 give the editor

- **Detection and version.** A Device Inquiry (`F0 7E 7F 06 01 F7`) gets an Identity Reply:
  manufacturer `7D` (development ID, placeholder), family `4D 37`, model `01 00`, then Board C's
  version as three bytes. This is SysEx, so the editor would need Web MIDI with `sysex: true`,
  which AGENTS.md says to ask about first. Without it, the port name still identifies an MD-7.
- **Live sound editing without SysEx**, once Board A implements Phase 1–2 of sound engine #5:
  - Patch select: Bank Select CC0 (0 Juno, 1 DX7, 2 piano/amyboard/user slots) + Program Change.
  - The twelve Free Play roles on CCs: 1 MOD, 74 cutoff, 71 resonance, 102 filter env, 103 key
    tracking, 104 filter type (zones of 32), 77 vibrato, 73/75/79/72 ADSR. Pitch bend and CC64
    as usual.
  - Read-back: CC119 asks for the current state, which comes back as the same CCs and Program
    Change; knob changes on the device are echoed as CCs.
- **To settle with the owner:** the CC1 velocity mirror Board C sends with every note clashes
  with MOD on CC1 (sound engine #5, §4), and the BLE-MIDI characteristic declaration lacks the Notify property
  the BLE-MIDI spec requires (noted in sound engine #4, unchanged).

These map onto the gated screens in `docs/v1-spec.md` §9: Sound and Patch select need sound engine #4 and
Board A's Phase 1; showing real values needs Phase 2. Effects, Settings and Patterns still need
firmware features nobody has started (ref 09, "Firmware prerequisites").

## Building and testing the firmware locally

Install ESP-IDF v5.5.3 (Espressif's default location is `~/esp/esp-idf`) and clone
`md7_protocol` next to `md7_sound_engine_amy`. Then, from the sound engine folder:

```bash
. ~/esp/esp-idf/export.sh && idf.py set-target esp32s3 && idf.py build
```

```bash
make -C test/host
```

The second runs the host tests sound engine #4 adds for the MIDI parser (AddressSanitizer and UBSan, no
hardware).
