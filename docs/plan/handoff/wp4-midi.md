# WP4: MIDI parsing and the virtual MD-7

You're building the MIDI side of the MD-7 editor: parsing what the device sends, a real Web MIDI
adapter, and a virtual MD-7 to test with until the hardware arrives. The current firmware only
sends MIDI; it doesn't receive any, and it sends no SysEx.

> **2026-12-14:** the `sysex: false` rule below is superseded. The editor now asks for SysEx on
> connect (`docs/plan/sysex-sync.md`).

## Read first

- `AGENTS.md`, `docs/plan/work-packages.md` ("Rules for every package"),
  `docs/plan/architecture.md` §3–5 and `docs/plan/testing.md` §3.
- `docs/reference/02-external-interfaces.md` §1–5 ("ref 02"): the exact bytes the device sends.
- What's already on `main`: `src/lib/midi/midi-access.ts` (WP0), with `MD7_PORT_NAMES`,
  `MidiInputInfo`, `MidiMessageListener`, `MidiAccess`, `MidiAccessError` and its codes, the
  `Md7Script` types, and the `VirtualMd7` interface. Build against these exactly.

## Build, in `src/lib/midi/` (you own it, except `midi-access.ts`)

1. **`parse.ts`:** a stateful parser from raw byte arrays to typed events (note on, note off, CC,
   other). It handles running status even though the device doesn't use it, treats note-on with
   velocity 0 as note-off, and pairs each note-on with the CC1 velocity mirror that follows it.
2. **`md7-state.ts`:** a reducer from events to monitor state: held notes (60–72 on the 13-key bed,
   others in an "outside" list), last velocity, detected channel, a message log (ring buffer of 200) and a notes counter.
3. **`detect.ts`:** `findMd7Inputs(inputs)` matches names containing `MD-7` (`MD7_PORT_NAMES`) and
   ranks USB before BLE.
4. **`webmidi-access.ts`:** `WebMidiAccess implements MidiAccess`, using the `webmidi` package
   (already a dependency) with `sysex: false`. Map failures to `MidiAccessError` codes:
   `unsupported` when there's no `navigator.requestMIDIAccess`, `insecure-context` when not
   `isSecureContext`, `permission-denied` for a refused prompt. Test it against a stubbed
   `navigator.requestMIDIAccess`.
5. **`virtual-md7.ts`:** `VirtualMidiAccess implements MidiAccess` hosts one or more virtual devices,
   and `createVirtualMd7()` implements `VirtualMd7`. `press`, `release` and `allNotesOff` emit
   exactly the firmware's byte sequences (ref 02 §4); `disconnect` and `reconnect` fire
   `onInputsChanged`; `play(script)` runs timed sequences using injectable timers so tests can use
   Vitest's fake timers.

There's no Node-side virtual MIDI port in this package: Node has no MIDI without a native
dependency. The real Web MIDI path gets tested with the hardware, or with any MIDI keyboard or a
DAW output named `MD-7 MIDI + HID`. If you think a Node MIDI package is worth adding, say so in
your PR rather than adding it.

## Done when

- Parser and reducer tests use byte-stream fixtures (chords, fast repeats, channel changes,
  disconnects), and the same streams come out of `VirtualMd7` in tests.
- `npm run check` passes. The work is committed, pushed, and has a PR to `main`.

## Don't

- Don't request SysEx, build UI or add dependencies.
- Don't edit `midi-access.ts` or other packages' folders. If the interface needs to change, stop
  and describe the change in your report.
