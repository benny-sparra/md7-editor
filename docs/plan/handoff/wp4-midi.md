# WP4: MIDI parsing and the virtual MD-7

You're building the MIDI side of the MD-7 editor: parsing what the device sends, a real Web MIDI
adapter, and a virtual MD-7 to test with until the hardware arrives. The current firmware only
sends MIDI; it doesn't receive any. First read `AGENTS.md`, `docs/plan/work-packages.md` ("Rules
for every package"), `docs/plan/architecture.md` §3–4, `docs/plan/testing.md` §3 and
`docs/reference/02-external-interfaces.md` §1–5.

## Build, in `src/lib/midi/` (you own it, except `midi-access.ts`)

1. **`parse.ts`:** a stateful parser from raw byte arrays to typed events (note on/off, CC, other).
   It handles running status even though the device doesn't use it, treats note-on with velocity 0
   as note-off, and pairs each note-on with the CC1 velocity mirror that follows it.
2. **`md7-state.ts`:** a reducer from events to monitor state: held notes (60–72 on the 13-key
   bed, others in an "outside" list), last velocity, detected channel, message log (ring buffer
   of 200), notes counter.
3. **`detect.ts`:** `findMd7Inputs(inputs)` matches names containing `MD-7` (USB `MD-7 MIDI + HID`,
   BLE `MD-7 MIDI`) and ranks USB first.
4. **`webmidi-access.ts`:** `WebMidiAccess implements MidiAccess`, using the `webmidi` package with
   `sysex: false`. Map permission failures to typed error codes.
5. **`virtual-md7.ts`:** implement the WP0 `VirtualMd7` interface from `midi-access.ts`. `VirtualMidiAccess` hosts virtual devices.
   `press`/`release`/`allNotesOff` emit exactly the firmware's byte sequences (ref 02 §4), and
   `play(script)` runs timed sequences.
6. **`scripts/virtual-md7.ts`:** a Node script that publishes a virtual MIDI output named
   `MD-7 MIDI + HID` and plays a demo, for manual testing of the real Web MIDI path. Use the `midi`
   npm package if WP0 added it; otherwise document the macOS IAC Driver route in the script header
   and send through it.

## Done when

- Parser and reducer tests use byte-stream fixtures (chords, fast repeats, channel changes,
  disconnects), and the same streams come out of `VirtualMd7` in tests.
- `npm run check` passes. The work is committed, pushed, and has a PR to `main`.

## Don't

- Don't request SysEx, build UI, or add dependencies. Don't edit other packages' folders.
