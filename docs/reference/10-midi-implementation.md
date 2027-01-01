# 10. MIDI implementation: audit and gaps

What the firmware does with MIDI, where in the source, and what is missing. For the player's and
developer's version, with every message, byte example and a chart, read the
[MIDI implementation guide](../midi-implementation-guide.md).

Read on 2026-12-27 from the `main` branches:

| Repository             | Board          | Commit     | Cited as |
| ---------------------- | -------------- | ---------- | -------- |
| `md7_display`          | A, display     | `39b57053` | `A:`     |
| `md7_sound_engine_amy` | C, sound       | `a216e9ee` | `C:`     |
| `md7_protocol`         | shared by A, C | `114a7907` | `P:`     |

`A:` and `C:` paths are under each repository's `main/`; `P:` is `include/md7_protocol.h`. Both
boards report version 1.0.1 (`A:core/fw_version.h`, `C:fw_version.h`), but so can older builds, so
the version doesn't say which of these features a unit has.

Since firmware 1.0.5 the MD-7's menu calls the Free Play mode **Synthesizer**.

**†** marks behaviour read from source and not known to have been tried on a unit. Section 6 lists
what has been.

## 1. How it fits together

- **Board C owns the connections.** It runs USB and Bluetooth, parses the bytes, answers SysEx
  about the SD card, and runs the clock.
- **Board A owns the meaning.** Board C forwards each channel message as `CMD_MIDI_IN`
  (`P:171-176`), and Board A decides what it does in the mode showing (`A:modes/midi_in.c:209-237`).
- **Anything the engine plays through `CMD_NOTE_ON` or the key bitmask goes out as MIDI**
  (`C:amy_bridge.cpp:2376-2379`). Sequencer and Drum Looper sounds use other commands
  (`C:comm/uart_slave_c.c:1562-1581`), so they don't.

| Item     | Value                                                                                   | Source                                           |
| -------- | --------------------------------------------------------------------------------------- | ------------------------------------------------ |
| Ports    | USB MIDI (Data port, with a HID mouse) or Bluetooth LE MIDI, never both. Both start off | `C:midi_out.c:40-48,91-104`                      |
| USB role | USB MIDI and USB audio share the port. Changing either restarts Board C                 | `C:midi_out.c:151-157`                           |
| Channel  | One, 1–16, for every mode and both directions. No omni                                  | `C:midi_out.c:66-73`, `A:modes/midi_in_map.c:49` |
| Identity | Answers Device Inquiry: manufacturer `7D`, family `4D 37`, model `01 00`                | `C:midi_in_parse.h:79-86`                        |

## 2. Implementation chart

`O` yes, `X` no.

| Message                         | Sent | Received | Notes                                                                                          |
| ------------------------------- | ---- | -------- | ---------------------------------------------------------------------------------------------- |
| Note on / off                   | O    | O        | In: Free Play and Beat & Sampler. Received notes are also sent back out † (gap 1)              |
| Velocity                        | O    | O        | Keys send 100, the arp 95, strums 40–120. Release velocity unused                              |
| Aftertouch (channel, key)       | X    | X        |                                                                                                |
| Pitch bend                      | O    | O        | Free Play. ±2 semitones, fixed (`C:amy_bridge.cpp:2654-2662`)                                  |
| Program Change with CC0         | O    | O        | Free Play patch = bank × 128 + program, 0–359 (`A:modes/midi_in_map.c:72-82`). CC32 ignored    |
| CC1 Mod                         | O    | O        | Free Play, a filter sweep                                                                      |
| CC7 Volume                      | O    | O        | In: Free Play. Out: only a disc set to "CC7"                                                   |
| CC10 Pan, CC11 Expression       | X    | O        | Free Play (`A:modes/midi_in_map.c:86-90`)                                                      |
| CC64 Sustain                    | X    | O        | Free Play †. The MD-7 has no hold control to send                                              |
| CC71–75, 77, 79, 102–104        | O    | O        | Free Play sound settings (`A:modes/midi_in_map.c:7-19`)                                        |
| CC105 (velocity mirror)         | O    | X        | With every note on and off (`C:midi_out.c:222-240`)                                            |
| CC119 (ask for current state)   | X    | O        | Free Play. Answers with the patch and 11 CCs                                                   |
| CC120, CC123 All off            | 123  | O        | 123 also goes out when the Sequencer starts or stops, and in reply to an incoming 120 or 123 † |
| CC121 Reset controllers         | X    | O        | Free Play †: bend, sustain, mod and expression (`A:modes/midi_in.c:195-203`)                   |
| RPN / NRPN                      | X    | X        |                                                                                                |
| Clock, Start, Stop              | O    | O        | Sent in Send, received in External                                                             |
| Continue                        | X    | O        | External                                                                                       |
| Song position, song select, MTC | X    | X        | Forwarded to Board A, which ignores them (`A:modes/midi_in_map.c:47-48`)                       |
| Active Sensing, System Reset    | X    | X        | Active Sensing is dropped on Board C (`C:midi_in.c:202`)                                       |
| System exclusive                | O    | O        | Section 4                                                                                      |

Changes to Free Play's patch and sound settings are reported whether or not a host asked. A value
the host set isn't sent back to it (`A:modes/midi_in.c:117-150`).

### Clock and transport

**MIDI Clock** in Settings is Internal (default), Send or External. In Internal the unit sends and
follows nothing. Since firmware 1.0.5 the row is in Settings → Developer.

- **Send.** Start when the Sequencer or Drum Looper starts playing, on its first step, then Clock at
  24 per quarter note until Stop (`C:midi_clock.c:139-166`). No Clock goes out while stopped, and
  carrying on is another Start.
- **External.** Board C's sequencer follows incoming Clock, and Start rewinds it. It locks on the
  second tick, limits the rate, and after 500 ms without Clock runs on its own at the last tempo,
  if it had measured one between 20 and 400 BPM (`C:midi_clock.c:66-137`, `C:midi_clock.h:32-40`).
  Board A's tempo and stop requests don't override a host's clock
  (`C:comm/uart_slave_c.c:1496-1516`).
- Start, Continue and Stop act only while the Sequencer or Drum Looper page is showing
  (`A:modes/midi_clock.c:116-132`). The differences between the two are in
  [05](05-board-a-modes-and-parameters.md) §4.7 and §5.5.

## 3. By mode

| Mode           | Receives                                                                      | Sends                                                                             |
| -------------- | ----------------------------------------------------------------------------- | --------------------------------------------------------------------------------- |
| Free Play      | Notes, bend, sustain, volume, expression, pan, patch, sound CCs, 119–121, 123 | Notes (keys, strum, arp), bend, patch, sound CCs                                  |
| Beat & Sampler | Notes 60–72 (the 13 pads), CC120, CC123                                       | Notes; CC123 on entry (`A:modes/mode_beat_sampler.c:1130-1131`)                   |
| Sequencer      | Start, Continue, Stop, Clock (External)                                       | Start, Clock, Stop (Send); CC123 on start and stop. **No notes**                  |
| Drum Looper    | Start, Continue, Stop, Clock (External)                                       | Start, Clock, Stop (Send). **No notes**                                           |
| Turntable      | Nothing                                                                       | Nothing                                                                           |
| MIDI / USB     | Nothing                                                                       | No notes: its keys work the page (`A:core/synthesizer_app.c:1826-1831,1890-1895`) |
| Settings       | Nothing                                                                       | Only C-HIGH, as a note † (`A:core/synthesizer_app.c:1832-1841`)                   |

SysEx works in every mode, and a disc set to CC7 sends in every mode
(`A:core/synthesizer_app.c:2983-2992`). Chord mode still exists in the code but isn't in the Fn
menu (`A:ui/ui_mode_nav.c:18-29`).

Changing mode releases the notes, sustain and bend held over MIDI and sets the host's volume,
expression and pan aside until Free Play is back (`A:modes/midi_in.c:101-115,216-222`).

## 4. System exclusive

The byte-level specification is `doc/sysex_implementation.md` in the sound engine repository;
the commands and worked examples are in the [guide](../midi-implementation-guide.md) §6.
Framing is `F0 7D 4D 37 <version> <sequence> <command> … F7`.

| Group      | Commands                                                     | State                                   |
| ---------- | ------------------------------------------------------------ | --------------------------------------- |
| Session    | `HELLO`, `PING`                                              | Built, tried                            |
| SD card    | Info, list, hash, read, write, delete, rename, sync sessions | Built, tried                            |
| Parameters | Get, set, dump, change notice: Free Play sound, Settings     | Built, tried (setting USB audio wasn't) |
| Parameters | The same for the MIDI / USB page and the volumes             | Built †                                 |
| Screen     | Subscribe, state, pixels or drawn objects; switch mode       | Built, tried                            |

Every reply except the short ones is lost over **Bluetooth**: Board C sends a reply only if it fits
one 20-byte packet, which leaves room for 17 bytes (`C:ble_midi.c:484-490`,
`C:midi_in_parse.c:135-142`) †. `HELLO`'s reply is 25.

## 5. Gaps, ranked

Ranked by how much each limits playing the MD-7 with other gear, away from a computer. That is the
project's test for firmware work: firmware gets what you need while playing; preparing and managing
stays in the editor.

| #   | Gap                                                                                                                                                                                                                                | Boards                                                  |
| --- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------- |
| 1   | **Received notes are sent back out**, each with a CC105, and an incoming CC120 or CC123 comes back as CC123 †. A host or keyboard that passes MIDI through can double notes or loop. Board C can't tell a host's note from a key's | Display, sound, protocol (a mark on host notes)         |
| 2   | **The Sequencer and Drum Looper send no notes**, so they can't play other gear                                                                                                                                                     | Sound; display and protocol too for a channel per track |
| 3   | **Only Free Play and Beat & Sampler take notes.** No playing or recording into the Sequencer, or triggering the Drum Looper                                                                                                        | Display                                                 |
| 4   | **Following a clock, the Sequencer times note lengths and offsets from its own BPM** (`A:modes/mode_sequencer.c:274-278`) †                                                                                                        | Display                                                 |
| 5   | **The arp ignores the clock** and keeps its own tempo (`A:modes/mode_freeplay.c:1605-1611`), and host notes don't feed the arp or strum (`A:modes/midi_in.c:155-158`)                                                              | Display; sound too to lock it to the beat               |
| 6   | **User WAV slots ignore most controls**: bend, sustain, pan, filter, vibrato and envelope go to the factory-patch voices only (`C:amy_bridge.cpp:2208-2216,2380-2389,2607-2641`) †                                                 | Sound                                                   |
| 7   | One channel for everything: no omni, and no channel per mode or track                                                                                                                                                              | Display, sound, protocol                                |
| 8   | Effects: Board C drops the effect parameters (`C:comm/uart_slave_c.c:686-707`), Board A never sends them, and no CC or SysEx reaches them                                                                                          | Sound, display; protocol for SysEx ids                  |
| 9   | Sound CCs work only in Free Play: nothing per pad, track or drum                                                                                                                                                                   | Display; sound for the pads                             |
| 10  | No RPN, so the bend range is fixed at ±2 semitones                                                                                                                                                                                 | Display, sound, protocol                                |
| 11  | No Song Position either way, and no Continue sent, so another sequencer can't join part-way                                                                                                                                        | Display, sound, protocol                                |
| 12  | A disc set to CC7 sends every 100 ms even at rest, and with both discs set to CC7 only M0 is sent (`A:modes/mode_midi.c:580-589`) †                                                                                                | Display                                                 |
| 13  | SysEx replies over 17 bytes are lost on Bluetooth, so an editor can't connect that way †                                                                                                                                           | Sound                                                   |
| 14  | No aftertouch in. The keys have no pressure sensing to send                                                                                                                                                                        | Display, sound                                          |
| 15  | The MIDI Clock setting, the Sequencer and Drum Looper patterns and their sounds can't be read or set over SysEx. An editor feature, so it needs a reason by the test above                                                         | Display, protocol; sound to carry a long pattern        |
| 16  | Upstream docs: `doc/midi_implementation.md` in the sound engine is still a proposal and partly out of date, `doc/sysex_implementation.md` says the screen mirror is untried, and `CMD_MIDI_PC` is defined twice (`P:179,183`)      | Sound and protocol (docs and a header, no behaviour)    |

1, 4 and 6 are faults in what exists; 2, 3 and 5 are the features that would add most. Gap 1 is
worth checking on a unit first, as it was only read from source.

**Closed since 2026-12-16:** clock and transport; CC7, CC10 and CC11 in; bend out; parameter pages
0–3; the screen mirror; switching mode over SysEx.

## 6. What has been tried on a unit

From the firmware pull requests and our own hardware sessions, 2026-12-10 to 2026-12-19, all over
USB. Later changes to the same code haven't been tried again; the Sequencer and Drum Looper moved to
16th-note steps after the clock was tested.

- **Free Play in:** notes, velocity, bend, CC0 with Program Change, CC74, CC7, CC11, CC10; held
  notes released on a mode change.
- **Free Play out:** CC119's answer, changes made on the device, Program Change, CC105, bend.
- **Beat & Sampler:** notes 60, 62 and 72 play their pads; 59 and 73 don't.
- **Clock:** Send and External with the Drum Looper, including a clock that stops.
- **SysEx:** session, card, parameter pages 0 and 1, screen, mode switch.

**Not tried:** anything over Bluetooth; CC64, CC121 and most sound CCs one by one; the Sequencer
with a host's clock, and how tightly Start lines up with step 1; parameter pages 2 and 3; whether a
host that passes MIDI through makes a loop (gap 1).
