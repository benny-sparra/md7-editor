# Sound, Effects and Settings: what's left to build

Status: 2026-12-10. Parked until the MD-7's MIDI support catches up.

The three screens were designed in v1 (`../v1-spec.md` §9), when the MD-7 accepted no MIDI. They
show every control disabled, with a "Needs firmware update" notice. The header no longer links to
them, but the code and the addresses (`/sound`, `/effects`, `/settings`) are still there.

| Screen   | Firmware today                                         | Editor work                    |
| -------- | ------------------------------------------------------ | ------------------------------ |
| Sound    | Receives changes (Free Play only), can't report values | Could be built now, write-only |
| Effects  | Sound engine drops every effect parameter              | Blocked                        |
| Settings | No MIDI messages for settings                          | Blocked                        |

## Sound

Merged upstream on 2026-12-10: [md7_protocol#1](https://github.com/moriarty486/md7_protocol/pull/1)
and [md7_display#1](https://github.com/moriarty486/md7_display/pull/1), on top of
[sound engine #4](https://github.com/moriarty486/md7_sound_engine_amy/pull/4). The display change
had not been tried on hardware when it was merged, and merged is not released
(`../upstream/firmware-progress.md`).

The MD-7 acts on these in Free Play, on the channel set on its MIDI / USB page. The full table is
in the sound engine's
[`doc/midi_implementation.md`](https://github.com/moriarty486/md7_sound_engine_amy/blob/main/doc/midi_implementation.md).

| Control in `SOUND_PARAMS` | Message                                     |
| ------------------------- | ------------------------------------------- |
| `bend`                    | Pitch bend, 14-bit                          |
| `mod`                     | CC 1                                        |
| `filterCutoff`            | CC 74                                       |
| `filterResonance`         | CC 71                                       |
| `filterEnv`               | CC 102                                      |
| `keyTracking`             | CC 103                                      |
| `filterType`              | CC 104, in zones of 32 (LP12, LP24, BP, HP) |
| `vibrato`                 | CC 77                                       |
| `attack`                  | CC 73                                       |
| `decay`                   | CC 75                                       |
| `sustain`                 | CC 79                                       |
| `release`                 | CC 72                                       |
| Patch select (new)        | CC 0 (bank 0–2), then Program Change        |

To build it:

1. Check on a unit that the messages work.
2. Give each parameter in `src/lib/params/` its MIDI message, and encode them in `src/lib/`.
3. Send through the MIDI output the editor already uses to play notes (`src/hooks/patch-notes.ts`).
   No SysEx is needed.
4. Enable the controls when an MD-7 is connected. Say that it must be in Free Play, with USB MIDI
   on, and on the same channel.

Without read-back the controls can only show what the editor last sent. Reading the real values
(CC 119 asks for them, and the MD-7 echoes disc turns) is Phase 2 of the MIDI proposal and isn't
written yet. It also needs the CC 1 clash settled: the sound engine mirrors note velocity on CC 1,
which is also MOD. Values aren't saved per patch on the device.

## Effects

Needs, in the firmware:

- The sound engine to implement `PARAM_FX_*` (reference doc 04 §5, doc 09 bug 2).
- MIDI messages for them. The proposal suggests CC 91, 93 and 94 for the effect depths (its §5);
  type and feedback have none yet.

## Settings

Needs, in the firmware:

- MIDI messages that change device settings: MIDI channel and transport, disc feel and feature,
  volumes, USB audio, dual output, LED brightness.
- A way to read the current settings back.

Nobody has proposed either yet. Changing USB MIDI or USB audio restarts the sound board, so the
editor would need to cope with losing the connection.

## Putting the links back

In `src/components/shell/app-nav.tsx`, add each screen to the header as it starts working. The
strings (`nav.sound`, `nav.effects`, `nav.settings`) are still in the locale files. Update
`e2e/gated.e2e.ts`, which checks that the header doesn't link to them.
