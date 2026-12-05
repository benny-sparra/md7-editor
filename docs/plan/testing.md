# Testing without an MD-7

Until the unit arrives, "the device" is a set of fakes that behave exactly like the firmware we've
read. Each fake states which reference section it reproduces, so it can be corrected when the
hardware disagrees.

## 1. Test layers

| Layer                | Tool                                                      | Runs on                        | Covers                                                          |
| -------------------- | --------------------------------------------------------- | ------------------------------ | --------------------------------------------------------------- |
| Domain unit tests    | Vitest                                                    | every `npm run check`          | parse, serialise, validate, WAV codec, MIDI parsing, patch data |
| Adapter tests        | Vitest plus fakes (`fake-indexeddb`, in-memory OPFS shim) | every check                    | workspace store, card stores, `webmidi` wrapper                 |
| Hook tests           | Vitest plus Testing Library (`renderHook`)                | every check                    | headless state and actions over fake adapters                   |
| Browser journeys     | Playwright, Chromium (Firefox `@smoke` only)              | CI `browser-tests`             | real File System Access, OPFS and Web MIDI code paths           |
| Firmware conformance | Real firmware C compiled on the host                      | CI `conformance` job           | the device reads what the editor writes, the same way           |
| Hardware pass        | The real MD-7                                             | by hand, once the unit arrives | everything the fakes assume (§6)                                |

## 2. The fake SD card

- **`MemoryCardStore`** keeps a map of path to bytes and behaves like a plain filesystem: it lists
  every entry in insertion order (unsorted, like FAT). The device's own filtering (hidden
  dot-files, only directories, `.wav` and `.sf2` visible, ref 06 §3) is a validation rule in WP1,
  not a store behaviour, so every store reports the same thing.
- **Fixture generator** (`src/test/fixtures/cards.ts`) builds cards in code, so there are no binary
  files in the repo:

  | Fixture                 | Contents                                                                                                                                                                                                                                                  |
  | ----------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
  | `emptyCard()`           | no files, no manifest                                                                                                                                                                                                                                     |
  | `firmwareExampleCard()` | the exact v3 manifest from ref 06 §6 plus matching WAVs                                                                                                                                                                                                   |
  | `typicalCard()`         | a few folders of kit samples, a kit using 7 keys, trims and tuning                                                                                                                                                                                        |
  | `brokenCard()`          | one file per validation rule: extensible WAV, 24-bit, float, 8-bit, fmt after data, path over 95 chars, 33 files in a folder, names sharing their first 20 characters, missing file, duplicate slot, manifest over 64 KB, stale `.tmp`, `MIC_TAKE_01.WAV` |

- **WAV fixtures** come from a small writer in `src/test/fixtures/wav.ts` that can produce any
  format tag, bit depth, rate, channel count and chunk order, including deliberately wrong headers.
- **In the browser**, a Playwright helper writes a fixture card into **OPFS** and exposes it to the
  page as a real `FileSystemDirectoryHandle`. A test-only hook stands in for `showDirectoryPicker`.
  The app's real File System Access code then runs against real browser file handles.

## 3. The virtual MD-7 (MIDI)

- **`VirtualMidiAccess`** plus **`VirtualMd7`** (architecture §4) emit exactly what `midi_out.c`
  sends: note on, then `Bn 01 vel`; note off, then `Bn 01 00`; panic `Bn 7B 00`. The port names are
  the real ones. Scripts can simulate playing, connecting, disconnecting and changing channel.
- **Emulator mode in the app:** a dev-only switch (`?emulator=1`, on by default under `npm run dev`
  until the unit arrives) swaps in the virtual adapters and shows a small 13-key panel that "plays"
  the virtual MD-7. This lets you click through the whole app without hardware. It is excluded from
  production builds.
- **Real Web MIDI path:** tested by hand, with the hardware or with any MIDI keyboard or DAW
  output named `MD-7 MIDI + HID` (on macOS, an IAC Driver bus). Node has no MIDI without a native
  dependency, so there's no Node-side virtual port for now. This covers permission prompts, port
  detection and the real `webmidi` wrapper. Playwright can't
  grant Web MIDI to a real OS port reliably, so automated journeys use the in-page virtual adapter.
- **Byte-stream fixtures:** captured sequences (chords, fast repeats, channel 10, interleaved
  CC1) as arrays, to unit-test the parser. Recordings from the real device replace or extend
  them in the hardware pass.

## 4. Firmware conformance harness (WP7)

The device-side rules the editor must satisfy live in plain C that doesn't depend on ESP-IDF
hardware:

- `md7_sound_engine_amy/main/load_info.c` (manifest parse, sanitise, write) plus cJSON
- the WAV header checks: `wav_parse_stream` in `sd_card_bridge.cpp` and `wave_parse_header` in
  `amy/transfer.c`

The harness:

1. Checks out the firmware repo at a pinned commit (the one the reference docs cite).
2. Compiles those files for the host with small stubs for logging and the filesystem, plus a
   `harness.c` CLI: `harness load-info <file>` prints the parsed kit and slots as JSON, and
   `harness wav <file>` prints what each parser accepts.
3. Runs in CI over every fixture card and over manifests the editor serialises. It asserts that the
   editor's own parser and validator agree with the firmware's result.

When the firmware changes, bumping the pinned commit shows exactly which rules moved. If the build
turns out to need too many stubs, the fallback is a hand-written TypeScript port of the same
functions, with the C quoted next to it.

## 5. Audio preview (optional, later)

AMY, the MD-7's synth engine, has a WebAssembly build. Running it in the page would let the patch
browser play a factory patch's real sound with no hardware. This isn't v1, but the patch browser
leaves room for a play button.

## 6. Hardware pass checklist (when the unit arrives)

The full run, with prep, expected results and a results table, is in
[hardware-pass.md](hardware-pass.md). These eight checks are folded into it.

| #   | Check                                                                                                               | Settles                  |
| --- | ------------------------------------------------------------------------------------------------------------------- | ------------------------ |
| 1   | Build a kit offline, insert the card, power on, open Beat & Sampler: do keys play straight away?                    | spec open question 1     |
| 2   | Do slot names written offline appear in the SFX browser and the slot picker without opening Beat & Sampler first?   | spec open question 2     |
| 3   | Play each `brokenCard()` file and compare it with the validator's verdict                                           | validation rules         |
| 4   | Record real USB-MIDI and BLE-MIDI byte streams (keys, chords, sequencer, looper) and replace the synthetic fixtures | MIDI fixtures            |
| 5   | Check port names on macOS and Windows, over USB and BLE                                                             | port detection           |
| 6   | Check trim and transpose by ear against the editor's audition                                                       | trim and pitch semantics |
| 7   | Confirm the folder-listing order and the 32-entry cut-off                                                           | listing rules            |
| 8   | Note the firmware versions on all three boards                                                                      | conformance pin          |
