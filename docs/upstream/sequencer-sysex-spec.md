# Sequencer and Drum Looper over SysEx: draft spec

Status: draft for the firmware owner's review, 2026-12-21 (Q1 of
[the sequencer plan](../plan/sequencer.md)). Once agreed it moves to the sound engine's
`doc/sysex_implementation.md`. Framing, value encodings, replies and errors are that document's.
Firmware references are to `md7_display` `main` at `c20616e`.

## 1. Song format

The MD-7 already writes a whole song as versioned bytes to keep it over a restart
(`main/modes/mode_sequencer.c:1942`). This format is those bytes behind a magic number, so Board A
can use one writer and one reader for both. Integers are little-endian.

| Bytes | Field           | Range                                     |
| ----- | --------------- | ----------------------------------------- |
| 4     | magic           | `4D 37 53 51` ("M7SQ")                    |
| 1     | version         | 1                                         |
| 1     | selected track  | 0–3                                       |
| 2     | BPM             | 50–180                                    |
| 1     | time signature  | 0–17: 1/2, 2/2, 3/2, 1/4 … 6/4, 1/8 … 9/8 |
| 1     | free timing     | 0 quantised, 1 free                       |
| …     | 4 tracks, below |                                           |

| Bytes  | Track field  | Range                                                                                  |
| ------ | ------------ | -------------------------------------------------------------------------------------- |
| 1      | type         | 0 notes, 1 sampler                                                                     |
| 1      | bars         | 1–99                                                                                   |
| 1      | octave       | `s8`, −2–2                                                                             |
| 2      | patch        | 0–257                                                                                  |
| 1      | volume       | 0–127                                                                                  |
| 1      | muted        | 0–1                                                                                    |
| 6      | effects      | attack, low pass, high pass, pitch (40–88, 64 none), release, pan; the rest 0–127      |
| 13 × 4 | kit          | `u8` kind (0 none, 1 WAV, 2 drum), `u16` slot 258–359 or drum note, `u8` bank          |
| 2      | steps stored | 0 to the loop length (bars × beats). Steps after these are empty                       |
| 1      | incomplete   | 0. The MD-7 sets 1 in its own memory when steps didn't fit; a host refuses such a song |
| …      | each step    | `u8` event count 0–13, then its events                                                 |

An event is 6 bytes: `u8` key 0–12, `u8` tick 0–95, `u16` duration in ticks, `u8` velocity 0–127,
`u8` flags (bit 0 quantised, others 0). Ticks are 48 to a quarter note. A key appears at most once
on a step.

- **Bank** is the playback bank of the moment. Writers send `FF` and readers ignore it: Board A
  picks banks again when it loads a song.
- **Tick** may be past the end of the step: changing the time signature leaves events as they were.
- **Events past the loop** stay in Board A's memory when a loop is shortened, but aren't in the song.
- **Effects**: loading a song has to mark each effect that isn't at its default as touched.
  Otherwise Board A never sends it to the sound engine (`mode_sequencer.c:444`).

An empty song is 298 bytes. The most a song can take is about 282 KB (four full 891-step tracks),
well past the 10 KB the MD-7 keeps for itself, so `SEQ_GET` has to send from the pattern and not
from that saved copy.

Golden vector: an empty song, plus E4 on track 1, step 2. `ONE_NOTE` in the editor's
`src/lib/sequencer/song-codec.test.ts`.

## 2. Drum Looper format

65 bytes. The MD-7's own copy is a C struct with padding (`main/modes/mode_drum_looper.c:141`), so
this one is laid out on its own.

| Bytes | Field   | Range                                                                                        |
| ----- | ------- | -------------------------------------------------------------------------------------------- |
| 4     | magic   | `4D 37 4C 50` ("M7LP")                                                                       |
| 1     | version | 1                                                                                            |
| 2     | BPM     | 60–400                                                                                       |
| 16    | steps   | bit _v_ is voice _v_ (0–6); bit 7 is 0                                                       |
| 7 × 6 | voices  | `u8` kind (1 WAV, 2 drum), `u16` slot or drum note, `u8` volume, `u8` pan, `s8` pitch −12–12 |

A drum note is one of the 21 in the MD-7's list (`mode_drum_looper.c:33`).

## 3. Commands

Board A answers these over the tunnel, gated on a new `HELLO` capability bit (7 is the next free).
`03`–`1F` is the range Board C forwards, and one tunnelled message is at most 127 bytes, so a song
crosses in chunks of up to 64 raw bytes.

| Cmd  | Name           | Request                                                                                         | Reply (after status)                     |
| ---- | -------------- | ----------------------------------------------------------------------------------------------- | ---------------------------------------- |
| `13` | `SEQ_GET`      | `u7` what (0 song, 1 looper), `u35` offset                                                      | `u35` total, `u35` offset, `blob`, `crc` |
| `14` | `SEQ_PUT`      | `u7` what, `u35` total, `u35` offset, `blob`, `crc`                                             | `u35` next offset                        |
| `15` | `SEQ_EVENT`    | `u7` track, `u14` step, `u7` key, `u7` on, `u7` tick, `u14` duration, `u7` velocity, `u7` flags | —                                        |
| `75` | `SEQ_CHANGED`  | notice: `u7` what, `u7` track (`7F` all), `u14` first step, `u14` last step                     | —                                        |
| `76` | `SEQ_POSITION` | notice: `u7` 0 stopped, 1 playing, 2 recording, then `u14` step for each track                  | —                                        |

- **Reading**: offset 0 takes a snapshot; later offsets read that snapshot, so an edit part way
  through can't tear it.
- **Writing**: Board A collects the whole song, checks it, then swaps it in. A bad song changes
  nothing (`bad-format`). `busy` while playing or recording.
- **`SEQ_EVENT`** works while playing. `on` 0 removes the event at that step and key.
- **`SEQ_CHANGED`** is not sent to the host that made the change. Changes during a take are gathered
  into one span and sent at most every 100 ms.
- **`SEQ_POSITION`** is sent on play, stop and record, and at each bar line.
- Track settings, BPM and the time signature go on a new parameter page.

## 4. Questions for the firmware owner

1. Is one format for the saved copy and SysEx right, or should they be free to differ?
2. A duration longer than 16383 ticks doesn't fit `SEQ_EVENT`'s `u14`. Is a clamp there acceptable?
3. Is a snapshot in PSRAM affordable? A full song needs 282 KB; a typical one is a few KB.
4. Should songs also be saved to the card, now that the last one survives a restart? The editor can
   keep any number of them with a set, without new card code on Board C.
