# Sequencer screen

Status: proposal, 2026-12-21. Nothing here is built. Firmware facts come from
[reference doc 05](../reference/05-board-a-modes-and-parameters.md) §4–5 and
[doc 10](../reference/10-midi-implementation.md). The protocol is the one in
[sysex-sync.md](sysex-sync.md).

## 1. Goal

Edit the MD-7's own 4-track sequencer and Drum Looper from the editor, over the USB cable:

1. **Keep patterns.** Save what was made on the device, keep it with a set, and send it back later.
   Today a pattern is gone when the MD-7 is switched off.
2. **Edit on a big screen.** All four tracks, every bar, as one grid, next to the track settings,
   with changes on either side showing on the other within a moment.

The MD-7 stays the clock and the player. The editor edits its data; it doesn't play notes itself.

## 2. Short answer

Worth doing, but the firmware comes first. The SysEx protocol has no pattern commands, and the
sequencer keeps nothing beyond RAM.

- **Firmware**: pattern read, write and change notices over the tunnel (display), and save and load
  to the SD card (display and sound engine).
- **Editor**: a pattern codec in `src/lib/`, saving patterns with sets, then a grid editor.
- **First win**: the Drum Looper. Its pattern is 16 bytes and it resets on every entry.

## 3. What's there today

| Piece          | Today                                                                                                                                                                                                                               |
| -------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Sequencer data | 4 tracks, 1–99 bars, up to 891 steps of 13 key slots, each event `{key, tick, dur, vel, flags}` (6 bytes). Track type, patch, octave, 6 FX, volume, mute and a 13-key kit. Master BPM 50–180, 18 time signatures, quantised or free |
| Persistence    | **None.** Patterns, track settings, BPM and time signature survive leaving the mode but not a reboot (doc 05 §4.1)                                                                                                                  |
| Drum Looper    | 16 steps × 7 voices (`uint8_t[16]`), BPM 60–400, per-voice source, volume, pitch, pan. The pattern resets on every entry; the rest is RAM only (doc 05 §5)                                                                          |
| SysEx          | Params, screen mirror, mode select and card files (`src/lib/sysex/protocol.ts`). Nothing for patterns. sysex-sync.md lists "pattern save/load" as F7, later                                                                         |
| MIDI           | No clock or transport in or out. Sequencer and Drum Looper ignore incoming MIDI (doc 10 gaps 1–2)                                                                                                                                   |
| Velocity       | The keys always send 100, so every recorded event has velocity 100 (doc 05 §10, item 13)                                                                                                                                            |

## 4. What this doesn't do

- **No sequencer in the browser.** Browser timers jitter, a DAW already sequences better, and it
  wouldn't fix lost patterns.
- **No velocity lane** until the firmware has a reason to store anything but 100. The format keeps
  the field, so nothing has to change later.
- **No MIDI clock** in this plan. It's a separate firmware change (§9).

## 5. The pattern format

One file per song: the master settings, four tracks and their events. A compact, versioned binary
format defined in the sound engine's `doc/sysex_implementation.md`, with golden byte vectors that
the firmware host tests and the editor's unit tests both check, the same route as the rest of the
protocol.

- **Sparse.** Only used event slots are stored, as `{step, key, tick, dur, vel, flags}`. The device's
  in-memory layout is ~70 KB per track at full length; a typical song is a few hundred bytes.
- **Self-contained.** Track type, patch, octave, FX and their `touched` bits, volume, mute, kit,
  bars; master BPM, time signature and sampling mode. Runtime fields (play head) stay out.
- **Kit references are slot numbers** (258–359), which belong to a set's `load_info.json`. A song
  is therefore saved inside a set, and the editor checks its WAV keys against that set's slots.
- **Drum Looper** gets its own small record: 16 bytes of steps, BPM and the per-voice settings.

On the card a song lives in the set folder (say `SEQ/SONGnn.SEQ`, 8.3-safe), so the existing
`planApply` / `applyPlan` sync and drift checks carry it with no new sync logic.

The editor parses it in `src/lib/sequencer/` as untrusted input: check the version, every length
and count, step < loop length, key ≤ 12, tick and duration within the step grid, and refuse
anything else with an error code. Hostile-input tests sit beside the good ones.

## 6. Protocol additions

All handled by Board A over the existing tunnel, gated on a new `HELLO` capability bit.

| Command                            | Purpose                                                                                                 |
| ---------------------------------- | ------------------------------------------------------------------------------------------------------- |
| `SEQ_GET` → song                   | Read the whole song in the format of §5, chunked like `READ`                                            |
| `SEQ_PUT <song>`                   | Replace the whole song. Refused while recording. Board A re-sends track setup and kits to Board C       |
| `SEQ_EVENT_SET`, `SEQ_EVENT_CLEAR` | One event at `{track, step, key}`: the grid's live edits                                                |
| `SEQ_CHANGED` (notice)             | Sent when the device changes the song (key toggle, record pass, clear). Carries the track and step span |
| `SEQ_TRANSPORT` (notice)           | Play, stop, record and the step at a bar line, rate-limited, so the grid can draw a play head           |
| `LOOPER_GET`, `LOOPER_PUT`, notice | The same for the Drum Looper record                                                                     |
| `SEQ_SAVE <n>`, `SEQ_LOAD <n>`     | Ask the device to save or load song _n_ on the card (§7)                                                |

Track settings, FX and master values go on a new param page through the existing `PARAM_GET`,
`PARAM_SET` and `PARAM_CHANGED`, so the Sound screen's code paths cover them. `SEQ_CHANGED` follows
the param rule: not echoed to the host that made the change.

## 7. Saving on the device

The editor can keep songs alone, but players also want them after a power cycle away from the
computer.

- Board A streams the song to Board C over UART; Board C, which owns the card, writes it to the set
  folder with the same `.part`-then-rename rule as `WRITE_BEGIN`, and sends `CARD_CHANGED`.
- On entering Sequencer mode Board A asks Board C for the last song and loads it.
- On the device, saving is a hold on an existing control or a Master popup row. Not a new menu:
  managing songs stays in the editor (as for sets).

## 8. The editor

| Layer      | What                                                                                                                                                                       |
| ---------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `src/lib/` | Song model and codec, validation codes, step-grid maths (steps per bar from the time signature, ticks per step), diffing two songs into `SEQ_EVENT_*` calls                |
| Fake       | `fake-md7.ts` gains a song and the new commands, so every hook and screen is tested without the unit                                                                       |
| Hook       | `useSequencer`: the song, connection state, edits with undo, applying device notices                                                                                       |
| Sets       | Songs listed inside the set they belong to, saved, imported from the device and synced with the rest of the set                                                            |
| Screen     | A Sequencer screen, gated like Effects until the firmware's capability bit is there: track list with settings, the step grid, master BPM and time signature, the play head |

Accessibility for the grid, per `AGENTS.md`:

- The grid is one tab stop. Arrow keys move between steps and keys, `Home` and `End` to the ends of
  a bar, `Page Up` and `Page Down` between bars. Space or Enter toggles an event.
- Each cell's name comes from the locale files ("Track 2, bar 3, step 1, E, on").
- The play head is decoration (`aria-hidden`) and only animates under `motion-safe:`. Transport
  state is announced through `role="status"`.
- Cells keep their size whatever their state; on, off and the cursor differ by more than colour and
  meet 3:1.

## 9. Order

| Id  | Work                                                                             | Where                 | Needs |
| --- | -------------------------------------------------------------------------------- | --------------------- | ----- |
| Q1  | Spec: song format, commands, golden vectors. Reviewed by the owner before code   | sound engine docs     | —     |
| Q2  | Drum Looper: `LOOPER_GET`/`PUT`/notice; keep the pattern across mode entries     | display               | Q1    |
| Q3  | Sequencer: `SEQ_GET`/`PUT`/`CHANGED`, param page for track and master settings   | display               | Q1    |
| Q4  | Save and load songs to the card                                                  | display, sound engine | Q3    |
| Q5  | Editor: codec, validation, fake device, songs saved with sets                    | `src/lib/`, sets      | Q1    |
| Q6  | Editor: Drum Looper editor                                                       | `src/components/`     | Q2,Q5 |
| Q7  | Editor: Sequencer grid with live edits and play head                             | `src/components/`     | Q3,Q5 |
| Q8  | Later: MIDI clock and transport out and in, so the MD-7 can follow or lead a DAW | sound engine, display | —     |

Q5 can start as soon as Q1 is agreed, against the fake. The firmware pull requests are merged by the
repository owner.

## 10. Risks and open questions

- **Editing while playing.** A `SEQ_PUT` mid-loop must swap the song at a step boundary, not tear
  it. Live single-event edits are safe; whole-song writes may be refused unless stopped.
- **PSRAM fallback.** If allocation fails, tracks hold only 128 steps (doc 05 §4.1). `HELLO` should
  report the real limit and the editor refuse longer songs with a clear reason.
- **Bank pool.** WAV keys need playback banks from pool 2–14. A song whose kits use more slots than
  that can't all sound; the editor should warn before sending it.
- **Time signature changes** change the step length, so events can fall outside the new grid. The
  firmware's rule for this needs reading before the editor copies it.
- **BPM byte order.** `CMD_SET_BPM` is sent `{lo, hi}` against the header's `hi, lo` (doc 05 §10,
  item 2). The spec must name one.
- **Tunnel load.** Notices during a record pass could flood the A↔C link; send spans, not single
  events, and pace them.
