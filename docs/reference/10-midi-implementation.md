# 10. MIDI implementation and gaps

Read from the `main` branches of the sound engine and display firmware on 2026-12-16. Read from
source, not re-tested on a unit. Parameter support over SysEx is still in open pull requests
(md7_protocol#5, md7_display#6, md7_sound_engine_amy#14) and is marked _pending_.

The clock and transport rows were read again on 2026-12-21, from display `c20616e0`, sound engine
`b764e83` and protocol `4f00353`.

## 1. Connections

| Item     | Value                                                                     |
| -------- | ------------------------------------------------------------------------- |
| Ports    | USB MIDI (the Data port, with a HID mouse) or Bluetooth LE MIDI, not both |
| Channel  | One, 1–16, set on the MIDI / USB Out page. No omni, no per-mode channels  |
| Identity | Answers Device Inquiry: manufacturer `7D`, family `4D 37`                 |
| SysEx ID | MIDI channel − 1, or `7F` for Device Inquiry                              |

## 2. Implementation chart

`O` yes, `X` no.

| Message                         | Sent | Received | Notes                                 |
| ------------------------------- | ---- | -------- | ------------------------------------- |
| Note on / off                   | O    | O        | In: Free Play and Beat & Sampler only |
| Velocity                        | O    | O        | Release velocity unused               |
| Aftertouch (channel, key)       | X    | X        |                                       |
| Pitch bend                      | X    | O        | Free Play                             |
| Program change                  | O    | O        | Free Play patch, with CC0             |
| CC0 Bank Select                 | O    | O        | Patch = bank × 128 + program          |
| CC1 Mod                         | O    | O        |                                       |
| CC7 Volume                      | O    | X        | Sent only by the disc "CC7" feature   |
| CC64 Sustain                    | X    | O        | Free Play                             |
| CC71–75, 77, 79, 102–104        | O    | O        | Sound settings, below                 |
| CC105 (velocity mirror)         | O    | X        | Sent with every note on and off       |
| CC119 (ask for current state)   | X    | O        | The unit answers with patch and CCs   |
| CC120, 123 All off              | 123  | O        |                                       |
| CC121 Reset controllers         | X    | O        |                                       |
| RPN / NRPN                      | X    | X        |                                       |
| Clock, Start, Stop              | O    | O        | Sent in Send, received in External    |
| Continue                        | X    | O        | External                              |
| Song position, song select, MTC | X    | X        |                                       |
| Active sensing, System reset    | X    | X        |                                       |
| System exclusive                | O    | O        | Section 4                             |

Sent patch and sound changes are Free Play's, reported while a host is following along.

### Clock and transport

**MIDI Clock** in Settings is Internal (default), Send or External. In Internal the unit sends and
follows nothing.

- **Send.** Start when the Sequencer or Drum Looper starts playing, on its first step, then Clock at
  24 per quarter note until Stop (`md7_sound_engine_amy/main/midi_clock.c:139-165`). No Clock goes
  out while stopped.
- **External.** Board C's sequencer follows incoming Clock, and Start rewinds it. It locks on the
  second tick, limits the rate, and after 500 ms without Clock runs on its own at the last tempo,
  if it had measured one between 20 and 400 BPM (`midi_clock.c:66-137`). Board A's tempo and stop
  requests don't override a host's clock (`main/comm/uart_slave_c.c:1487-1507`).
- Start, Continue and Stop act only while the Sequencer or Drum Looper page is showing
  (`md7_display/main/modes/midi_clock.c:116-132`). The differences between the two are in
  [05](05-board-a-modes-and-parameters.md) §4.7 and §5.5.

## 3. Receiving, by mode

| Mode           | What it acts on                                                    |
| -------------- | ------------------------------------------------------------------ |
| Free Play      | Notes, bend, sustain, patch, sound CCs, CC119, CC120, CC121, CC123 |
| Beat & Sampler | Notes 60–72 (the 13 pads), all notes off                           |
| Sequencer      | Start, Continue, Stop (External)                                   |
| Drum Looper    | Start, Continue, Stop (External)                                   |
| All others     | Nothing                                                            |

Changing mode releases notes, sustain and bend held over MIDI.

| CC  | Setting         | CC  | Setting |
| --- | --------------- | --- | ------- |
| 1   | Mod             | 77  | Vibrato |
| 74  | Filter cutoff   | 73  | Attack  |
| 71  | Resonance       | 75  | Decay   |
| 102 | Filter envelope | 79  | Sustain |
| 103 | Key tracking    | 72  | Release |
| 104 | Filter type     |     |         |

## 4. System exclusive

The byte-level specification is `doc/sysex_implementation.md` in the sound engine repository.
Framing is `F0 7D 4D 37 <version> <sequence> <command> … F7`.

| Group      | Commands                                                     | State                |
| ---------- | ------------------------------------------------------------ | -------------------- |
| Session    | `HELLO`, `PING`                                              | Built                |
| SD card    | Info, list, hash, read, write, delete, rename, sync sessions | Built                |
| Parameters | Get, set, dump, change notice (Free Play sound, Settings)    | _Pending_            |
| Screen     | Subscribe, screen state, screen tiles                        | Specified, not built |

## 5. Gaps

Ordered by how much they limit playing the MD-7 with other gear.

| #   | Gap                                                                                   | Needs              |
| --- | ------------------------------------------------------------------------------------- | ------------------ |
| 1   | No song position or Continue out; in External, sequencer note lengths use its own BPM | Display, sound     |
| 2   | No notes or controls are received in Sequencer, Drum Looper, Turntable or other modes | Display            |
| 3   | No pitch bend or sustain pedal output                                                 | Display, sound     |
| 4   | Volume (CC7), expression (CC11) and pan (CC10) are not received                       | Display, sound     |
| 5   | Effects: the sound board drops the effect parameters, and no CC or SysEx reaches them | Sound, display     |
| 6   | Filter type and the other sound CCs work only in Free Play; no per-pad control        | Display            |
| 7   | MIDI page, disc feel and volumes can't be read or set over SysEx (pages 2 and 3)      | Display            |
| 8   | No RPN, so the bend range is fixed                                                    | Display            |
| 9   | No aftertouch                                                                         | Sound (engine use) |
| 10  | No patch or kit backup as SysEx; sound settings are not saved per set                 | Display, sound     |
| 11  | `doc/midi_implementation.md` in the sound engine is a proposal and partly out of date | Docs               |

Before building any of these, apply the project's test: firmware gets what you need while playing
away from the computer; preparing and managing stays in the editor. By that test 1–4 come first,
and 7 and 10 need a reason.

Not checked here: the Bluetooth path on a unit, how the pads send notes out, and timing.
