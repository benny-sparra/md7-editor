# Sequencer screen

Status: in progress, 2026-12-21. The song format and commands are drafted
([spec](../upstream/sequencer-sysex-spec.md)) and wait for the firmware owner. The editor has the
song codec and a first Sequencer screen at `/sequencer`, which the header doesn't link to. Nothing reaches the
MD-7 yet. The protocol is the one in [sysex-sync.md](sysex-sync.md).

Checked against the display firmware's `main` at `c20616e`: since this plan was first written the
MD-7 has begun to keep the current song and Drum Looper pattern over a restart, and to follow and
send MIDI clock.

## 1. Goal

Edit the MD-7's own 4-track sequencer and Drum Looper from the editor, over the USB cable:

1. **Keep patterns.** Save what was made on the device, keep it with a set, and send it back later.
   The MD-7 keeps only one song and one Drum Looper pattern, the last ones made.
2. **Edit on a big screen.** All four tracks, every bar, as one grid, next to the track settings,
   with changes on either side showing on the other within a moment.

The MD-7 stays the clock and the player. The editor edits its data; it doesn't play notes itself.

## 2. Short answer

Worth doing. The SysEx protocol has no pattern commands, so the firmware needs them first, but the
MD-7 already writes a song as versioned bytes, which the format reuses.

- **Firmware**: song read, write and change notices over the tunnel (display).
- **Editor**: a song codec in `src/lib/`, a grid editor, then songs saved with sets.
- **First win**: the Drum Looper. Its whole pattern fits in 65 bytes.

## 3. What's there today

| Piece          | Today                                                                                                                                                                                                                               |
| -------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Sequencer data | 4 tracks, 1–99 bars, up to 891 steps of 13 key slots, each event `{key, tick, dur, vel, flags}` (6 bytes). Track type, patch, octave, 6 FX, volume, mute and a 13-key kit. Master BPM 50–180, 18 time signatures, quantised or free |
| Persistence    | The current song and Drum Looper pattern are kept in NVS, one of each. The song has a 10 KB budget: steps that don't fit are left out (`mode_sequencer.c:1942`). No songs on the card                                               |
| Drum Looper    | 16 steps × 7 voices (`uint8_t[16]`), BPM 60–400, per-voice source, volume, pitch, pan. All of it is kept in NVS                                                                                                                     |
| SysEx          | Params, screen mirror, mode select and card files (`src/lib/sysex/protocol.ts`). Nothing for patterns. sysex-sync.md lists "pattern save/load" as F7, later                                                                         |
| MIDI           | Clock and transport in and out, on both. Neither plays notes from incoming MIDI                                                                                                                                                     |
| Velocity       | The keys always send 100, so every recorded event has velocity 100 (doc 05 §10, item 13)                                                                                                                                            |

## 4. What this doesn't do

- **No sequencer in the browser.** Browser timers jitter, a DAW already sequences better, and it
  wouldn't keep the MD-7's own patterns.
- **No velocity lane** until the firmware has a reason to store anything but 100. The format keeps
  the field, so nothing has to change later.
- **No MIDI clock work.** The firmware has it now.

## 5. The song format

In the [draft spec](../upstream/sequencer-sysex-spec.md) §1–2. In short: `M7SQ`, a version, then the
bytes the MD-7 already saves. A song names sample slots (258–359), which belong to a set's
`load_info.json`, so the editor saves songs inside a set and checks their WAV keys against its slots.

The editor parses it in `src/lib/sequencer/` as untrusted input and refuses anything out of range
with an error code. A tick past the end of a step is allowed: the MD-7 leaves events alone when the
time signature changes.

## 6. Protocol additions

In the draft spec §3: read and write a song or looper pattern in chunks, set one event, and notices
for changes and the play position, behind a new `HELLO` capability bit. Track settings and master
values go on a new parameter page.

## 7. Saving on the device

The MD-7 keeps its last song over a restart, so saving more of them to the card is no longer needed
for a first version: the editor keeps songs with a set and sends one when asked. Songs on the card,
for playing away from the computer, are a question for the firmware owner (spec §4).

## 8. The editor

| Layer      | What                                                                                                                                                                       |
| ---------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `src/lib/` | Song model and codec, validation codes, step-grid maths (steps per bar from the time signature, ticks per step), diffing two songs into `SEQ_EVENT_*` calls                |
| Fake       | `fake-md7.ts` gains a song and the new commands, so every hook and screen is tested without the unit                                                                       |
| Hook       | `useSequencer`: the song, connection state, edits with undo, applying device notices                                                                                       |
| Sets       | Songs listed inside the set they belong to, saved, imported from the device and synced with the rest of the set                                                            |
| Screen     | A Sequencer screen, gated like Effects until the firmware's capability bit is there: track list with settings, the step grid, master BPM and time signature, the play head |

The screen follows the MD-7's own: four tracks across a wide screen in the track colours. The chosen
track is open, with a row for each of the 13 keys, and a click on a key's step adds or removes a
note. The other three are the device's thin rows of steps, and a click opens one.

Accessibility, per `AGENTS.md`:

- The tracks are one tab stop, in the open track's notes. Left and Right move by a step, Up and Down
  by a key, `Home` and `End` to the ends of a bar, `Page Up` and `Page Down` by a bar. Up and Down
  past the notes reach the other tracks, and Enter opens one.
- The computer keyboard's letters add and remove notes on the chosen step from anywhere on the
  screen, and what they change is announced. The piano down the side does the same for the pointer.
- The play head, once there is one, is decoration (`aria-hidden`) and only animates under
  `motion-safe:`. Transport state is announced through `role="status"`.
- Steps keep their size whatever their state; on, off and the chosen step differ by more than colour
  and meet 3:1.

## 9. Order

| Id  | Work                                                                         | Where                 | Needs | Status  |
| --- | ---------------------------------------------------------------------------- | --------------------- | ----- | ------- |
| Q1  | Spec: formats, commands, golden vectors. Agreed by the owner before firmware | `docs/upstream/`      | —     | Drafted |
| Q2  | Drum Looper read, write and notice                                           | display               | Q1    |         |
| Q3  | Song read, write, events and notices; parameter page for track settings      | display               | Q1    |         |
| Q4  | Songs on the card, if wanted (§7)                                            | display, sound engine | Q3    |         |
| Q5a | Song and looper codecs                                                       | `src/lib/`            | —     | Done    |
| Q5b | Commands in `src/lib/sysex/` and the fake device; songs saved with sets      | `src/lib/`, sets      | Q1    |         |
| Q6  | Drum Looper editor                                                           | `src/components/`     | Q2,Q5 |         |
| Q7a | Tracks and keys, on a song that lives on the screen                          | `src/components/`     | Q5a   | Done    |
| Q7b | Live edits, undo, track settings, play head; then a link in the header       | `src/components/`     | Q3,Q5 |         |

The firmware pull requests are merged by the repository owner.

## 10. Risks and open questions

- **Editing while playing.** A `SEQ_PUT` mid-loop must swap the song at a step boundary, not tear
  it. Live single-event edits are safe; whole-song writes may be refused unless stopped.
- **PSRAM fallback.** If allocation fails, tracks hold only 128 steps (doc 05 §4.1). `HELLO` should
  report the real limit and the editor refuse longer songs with a clear reason.
- **Bank pool.** WAV keys need playback banks from pool 2–14. A song whose kits use more slots than
  that can't all sound; the editor should warn before sending it.
- **Time signature changes** leave every event at its step number with its old tick and length, so a
  whole-step note in 4/4 covers two steps in 4/8 (`mode_sequencer.c:1062`). The editor does the same.
- **Drum pads are lost on restart.** The MD-7's restore turns a sampler track's drum sounds into
  none, and doesn't send saved effects to the sound engine (`mode_sequencer.c:2017`). Both need
  fixing before a song written with the same reader comes back whole.
- **BPM byte order.** `CMD_SET_BPM` is sent `{lo, hi}` against the header's `hi, lo` (doc 05 §10,
  item 2). The spec must name one.
- **Tunnel load.** Notices during a record pass could flood the A↔C link; send spans, not single
  events, and pace them.
