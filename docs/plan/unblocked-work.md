# Work that needs neither a device nor new firmware

Status: list, 2026-12-04. The firmware request
([moriarty486/md7_sound_engine_amy#1](https://github.com/moriarty486/md7_sound_engine_amy/issues/1))
is open with no reply, so everything behind it stays gated: the Sound, Effects, Patch select,
Settings and Patterns screens (`docs/v1-spec.md` §9). This page lists what can still be built
and tested with the fakes, fixtures and the emulated device alone (`testing.md`).

| #   | Work                                             | Kind                          | State                                  |
| --- | ------------------------------------------------ | ----------------------------- | -------------------------------------- |
| 1   | Slice a loop into a kit                          | Feature                       | Session started 2026-12-04             |
| 2   | Batch import, the missing parts                  | Feature                       | Session started 2026-12-04             |
| 3   | Mic takes into the Library                       | Decision, then a small build  | Open question in `sets.md` §9          |
| 4   | Keep or convert 44.1 kHz imports                 | Decision                      | Open question in `v1-spec.md` §12 Q3   |
| 5   | Playwright journey backlog                       | Tests                         | Owed since WP9                         |
| 6   | Works offline, installable                       | Feature                       | Not started                            |
| 7   | Firefox card fallback                            | Feature                       | Deferred past v1 by the browser policy |
| 8   | Import a Set from a zip                          | Feature                       | Not started                            |
| 9   | Record a sample in the browser                   | Feature                       | Not started                            |
| 10  | Printable kit sheet                              | Feature                       | Not started                            |
| 11  | More languages                                   | Translation                   | Not started                            |
| 12  | Hear patches without the device                  | Spike, then a feature         | Not started                            |
| 13  | Record what you play to a MIDI file              | Feature, useful with the unit | Not started                            |
| 14  | Play the kit in the browser from the MD-7's keys | Feature, useful with the unit | Not started                            |

## 1. Slice a loop into a kit

Import one loop (a drum break, a phrase), find its hits, cut it at those points and put the pieces
in free slots and on consecutive kit keys, so the loop plays from the key bed. Nothing about it
needs firmware: each piece is an ordinary 16-bit PCM WAV, and the kit is `load_info.json`.

Builds on what's there:

- `src/lib/wav/edit.ts` (the recipe model) and `dsp.ts`, with zero-crossing snapping from
  `sample-editing.md` §10.1. A slice is a crop of the source, so it fits `derivedFrom` with one
  edit, like any other edited sample (`sample-editing.md` §10.4).
- `useSlots` and `useKit` for the assignment. The kit has 13 keys (C4–C5), so a loop with more
  hits needs a rule: merge the closest, keep the first 13, or let the user choose.
- The device's limits still apply per piece (ref 06 §5–6, `cardFileName`).

## 2. Batch import, the missing parts

Already built: the import queue takes many files or a whole folder
(`src/components/samples/import-panel.tsx`, `useImport`), converts each with per-file status,
skips a file already in the Library by its content hash (`SampleLibrary.add`), accepts tags, and
the Library can put the samples shown into free slots in order (`library-panel.tsx`).

Still missing, to be confirmed against the code first:

- Tags from the folder a file came from (`webkitRelativePath`), so a folder of kits stays sorted.
- Saying when a file was already in the Library instead of passing it silently as done.
- Bulk actions in the Library: select several, tag, remove.
- Card file names for a large batch: many files with the same first 20 characters, or more than
  32 entries in one folder (`cardFileName`).
- A report of slots on the card that no kit key uses, and samples in the Library that no Set uses.

## 3. Mic takes into the Library

Takes recorded on the device show on the card (`src/components/card/mic-takes.tsx`). Decide
whether they enter the Library automatically when the card is read, or only when the user saves
On device as a Set (`sets.md` §9). After that it's a small build on the existing import path.

## 4. Keep or convert 44.1 kHz imports

Converting everything to 48 kHz is simple but costs about 9 % more space per file. Keeping
44.1 kHz files as they are saves space if the device plays both rates equally well (ref 06).
Decide, then change `prepare` in `useImport` if needed.

## 5. Playwright journey backlog

UI work since WP9 has changed existing assertions without adding journeys. Still without one:
the settings menu (only reached in passing by `card.e2e.ts` and `monitor.e2e.ts`), info tips, the
rocker control, the unsupported-browser notice (a good Firefox `@smoke` test beside
`app.e2e.ts`), and the gated screens' disabled controls and firmware note. Check the Samples trim
editor too: `card.e2e.ts` touches trim, but may not cover the editor.

## 6. Works offline, installable

The app runs entirely in the browser and keeps its data in IndexedDB and OPFS, so a service worker
that caches the build would let it open with no connection, and a manifest would make it
installable. Two things to change on the way:

- `public/_headers` sets `worker-src 'none'`, which blocks a service worker. Widen it to `'self'`
  and update `src/test/security-headers.test.ts`.
- A PWA plugin is a new dependency, which only WP0 adds. A small hand-written worker avoids that.

## 7. Firefox card fallback

Read the card through `<input webkitdirectory>` and download a zip of the changed files
(`v1-spec.md` §3, acceptance criterion 6). `CardStore` leaves room for it, and `backup-zip.ts`
already builds zips. The browser policy (`README.md` §2) defers it past v1, so it waits for a
decision to do it.

## 8. Import a Set from a zip

A Set exports as a zip (`src/lib/sets/export-zip.ts`), but nothing reads one back. Importing it
would let people share a kit and move Sets between computers or browsers. The zip reader for
sample bundles (`src/lib/workspace/sample-bundle.ts`) and the Library's skip-by-hash cover most of
it. Decide what happens when the zip's name matches an existing Set, and validate the manifest as
the card import does (`src/lib/sets/import-card.ts`).

## 9. Record a sample in the browser

Nothing in `src/` records audio yet. A record button would capture the microphone (`getUserMedia`
with `MediaRecorder`, or an `AudioWorklet` for raw PCM), convert the take like any import, and open
it in the sample editor to trim. `sample-editing.md` §3 left recording out of v1, so it needs its
own short plan: input choice, level meter, a count-in, and the permission prompt's wording.
`public/_headers` sets `microphone=()` in `Permissions-Policy`, which blocks the microphone, so it
needs to allow `self` (and `src/test/security-headers.test.ts` with it).

## 10. Printable kit sheet

A print view of a Set: each kit key with its sample's name, slot, tuning and trim, plus the user
patches. The device's screen shows one key at a time, so a sheet beside it helps. It needs print
styles and a layout, no new data.

## 11. More languages

Only `en-GB` and `en-US` exist. Lazy loading (`src/i18n/index.ts`) and the check that every locale
has every key (PR 49) are in place, so a language is mostly translation and a review by a fluent
speaker. Check the layout with longer strings, and the device's own terms where the manual has a
translation.

## 12. Hear patches without the device

The MD-7's sound engine is AMY (ref 04). If AMY can run in the browser, the Patches screen could
play factory patches with no MD-7 attached, using the AMY strings the Juno-106 conversion already
makes. A browser build of AMY hasn't been confirmed, so this starts as a spike: find one, check its
licence and size, and play one patch. Adopting it is a new dependency, which is WP0's call.

## 13. Record what you play to a MIDI file

The device already sends its notes over USB-MIDI, and the monitor parses them (`src/lib/midi/`).
Record that stream and save it as a Standard MIDI File for a DAW. The virtual MD-7 is enough to
build and test it; it's only useful once the unit is connected.

## 14. Play the kit in the browser from the MD-7's keys

Use the device as a controller: incoming notes play the current Set's samples from the Library,
with their trim and tuning, through the existing audition path (`useAudition`). That lets a user
check a Set before copying it to the card. Like item 13, it's built and tested with the virtual
MD-7 but needs the unit to be useful.

## Not on this list

- **Needs the unit:** the hardware checklist (`testing.md` §6) and the boot questions it settles
  (`v1-spec.md` §12 Q1–Q2), and a Web Serial experiment with Board A's debug console (ref 02 §6),
  which can dump state and the screen but has no stable reply format.
- **Firmware work itself:** the changes in the upstream issue, which happen in the firmware
  repository rather than here.
