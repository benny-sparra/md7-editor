# Work that needs neither a device nor new firmware

Status: list, 2026-12-04. The firmware request
([moriarty486/md7_sound_engine_amy#1](https://github.com/moriarty486/md7_sound_engine_amy/issues/1))
is open with no reply, so everything behind it stays gated: the Sound, Effects, Patch select,
Settings and Patterns screens (`docs/v1-spec.md` §9). Update 2026-12-07: the owner gave us write
access to the sound engine, and MIDI input was merged on 2026-12-09, but the screens stay gated until
Board A acts on it and a firmware ships
([`../upstream/firmware-progress.md`](../upstream/firmware-progress.md)). This page lists what can still be built
and tested with the fakes, fixtures and the emulated device alone (`testing.md`).

| #   | Work                                             | Kind                          | State                                  |
| --- | ------------------------------------------------ | ----------------------------- | -------------------------------------- |
| 1   | Slice a loop into a kit                          | Feature                       | Built, PR #55                          |
| 2   | Batch import, the missing parts                  | Feature                       | Built, PR #54                          |
| 3   | Mic takes into the Library                       | Decision, then a small build  | Open question in `sets.md` §9          |
| 4   | Keep or convert 44.1 kHz imports                 | Decision                      | Open question in `v1-spec.md` §12 Q3   |
| 5   | Playwright journey backlog                       | Tests                         | Done, PR #52                           |
| 6   | Works offline, installable                       | Feature                       | Not started                            |
| 7   | Firefox card fallback                            | Feature                       | Deferred past v1 by the browser policy |
| 8   | Import a Set from a zip                          | Feature                       | Built                                  |
| 9   | Record a sample in the browser                   | Feature                       | Not started                            |
| 10  | Printable kit sheet                              | Feature                       | Built                                  |
| 11  | More languages                                   | Translation                   | Not started                            |
| 12  | Hear patches without the device                  | Spike, then a feature         | Spike done: adopt, own build           |
| 13  | Record what you play to a MIDI file              | Feature, useful with the unit | Built                                  |
| 14  | Play the kit in the browser from the MD-7's keys | Feature, useful with the unit | Built                                  |
| 15  | Use tags to find samples and build kits          | Feature, three phases         | Phases 1, 1a and 2 built; 2b, 3 open   |
| 16  | Open your own DX7 and Juno-106 banks             | Feature, IMP0–IMP4            | Planned in `bank-import.md`            |
| 17  | Tags from the metadata in sample files           | Feature, two phases           | Waits for WP0 to add `music-metadata`  |

## 1. Slice a loop into a kit

Built 2026-12-04 in [PR #55](https://github.com/benny-sparra/md7-editor/pull/55); plan and decisions
in [loop-slicing.md](loop-slicing.md). Slice into kit in the Library finds a loop's hits, lets the
user move, add and remove slice points, and places the pieces in free slots and on kit keys from C4.
With more than 13 hits it keeps the 13 most salient. Each piece is an edited sample (a crop of the
loop) in its own card folder, `samples/<stem>/`.

Left open: each piece stores the whole loop as its original. If that storage shows up in practice,
a `parentId` in `derivedFrom` would let pieces share it, which is a WP0 type change
(`loop-slicing.md` §10.2).

## 2. Batch import, the missing parts

Built 2026-12-04 in [PR #54](https://github.com/benny-sparra/md7-editor/pull/54); plan and decisions
in [batch-import.md](batch-import.md). Imports are tagged with the folders they came from, files
already in the Library say so and gain the new tags, and the Library has a tag filter and bulk add
to slots, export, tag, untag and remove. Shortened card names keep a trailing number, and a card
folder past 32 entries spills into `samples-2/`, `samples-3/` and so on.

Dropped: the report of unused slots and samples. The Kit screen's Unused filter and the Library's
Remove unused samples already cover it.

## 3. Mic takes into the Library

Takes recorded on the device show on the card (`src/components/card/mic-takes.tsx`). Decide
whether they enter the Library automatically when the card is read, or only when the user saves
On device as a Set (`sets.md` §9). After that it's a small build on the existing import path.

## 4. Keep or convert 44.1 kHz imports

Converting everything to 48 kHz is simple but costs about 9 % more space per file. Keeping
44.1 kHz files as they are saves space if the device plays both rates equally well (ref 06).
Decide, then change `prepare` in `useImport` if needed.

## 5. Playwright journey backlog

Done in [PR #52](https://github.com/benny-sparra/md7-editor/pull/52), merged 2026-12-04 before
this list was written: `browser-support`, `controls`, `editor-settings`, `gated` and `trim`
journeys cover the settings menu, info tips, the rocker, the unsupported-browser notice, the gated
screens and the trim editor. New UI still adds its own journey.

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

Built 2026-12-04; plan and decisions in [set-zip-import.md](set-zip-import.md). New set from zip,
on Home, reads a Set export, a card backup or a zipped card folder into a read-only card and runs
the card import on it, so people can share a kit or move Sets between browsers. The Set is named
after the zip, numbered on a clash, and exports now keep the whole Set name in the file name. A zip
with a path outside it, no manifest, a broken manifest, too many entries or over 512 MiB is
refused before anything is inflated. Zip imports record `{ kind: 'zip', fileName }` as their
origin, a SET0 change.

## 9. Record a sample in the browser

Nothing in `src/` records audio yet. A record button would capture the microphone (`getUserMedia`
with `MediaRecorder`, or an `AudioWorklet` for raw PCM), convert the take like any import, and open
it in the sample editor to trim. `sample-editing.md` §3 left recording out of v1, so it needs its
own short plan: input choice, level meter, a count-in, and the permission prompt's wording.
`public/_headers` sets `microphone=()` in `Permissions-Policy`, which blocks the microphone, so it
needs to allow `self` (and `src/test/security-headers.test.ts` with it).

## 10. Printable kit sheet

Built 2026-12-07. Print kit sheet, on the Kit screen, opens the browser's print dialog. The sheet
(`src/components/kit/kit-sheet.tsx`, rows from `src/lib/sets/kit-sheet.ts`) lists the 13 kit keys
and every user patch with its slot, name, card path, keys, tuning, trim, length and format, in
dark ink on white (the `paper` tokens). It renders into `<body>` and shows only in print, where
`index.css` hides the app beside it, so the browser's own Print on the Kit screen gives it too. The
device's screen shows one key at a time, so a sheet beside it helps.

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

Spike done 2026-12-09: [amy-in-browser.md](amy-in-browser.md). Upstream AMY's web build (1.2.222,
MIT) plays our Juno strings in Chromium as user patches, at the right pitch. It needs
`'wasm-unsafe-eval'` in `script-src` and COEP for cross-origin isolation. Upstream's prebuilt files
are 3.8 MB gzipped, nearly all drum samples, so the recommendation is to adopt AMY with our own
synth-only build from a pinned commit. Whether it sounds like the MD-7 waits for a hardware pass.

## 13. Record what you play to a MIDI file

Built 2026-12-09. Record MIDI, in the footer, records what the MD-7 plays on any screen, through
the monitor's subscription (`src/hooks/use-midi-recorder.ts`). While a take runs, a toast shows the
note count with Stop and save, so stopping doesn't need the footer in view. Stop and save downloads
a format 0 Standard MIDI File (`src/lib/midi/smf.ts`): 120 bpm at 960 ticks per quarter, the first
note at time zero, channel messages only, without the CC1 velocity mirrors (ref 02 §4), which a DAW
would play as mod wheel moves. Notes still held at the stop get a note off there. A take with no
notes saves nothing and says so, and one that reaches 100 000 messages stops and saves itself. The
button needs a connected MD-7 and says so otherwise. Check against the unit in the hardware pass:
that a take's timing and velocities match what was played.

## 14. Play the kit in the browser from the MD-7's keys

Built 2026-12-06. The Kit screen's Play along switch already auditioned a key when the MD-7
played it, but one sample at a time, at one level, to the end of its trim. It now plays the Set as
the device's Beat & Sampler kit plays the card (ref 04 §8.1, `sampler_play_wav` and
`sampler_note_off`): four voices, a key retriggering its own voice, the next voice in turn cut for
a fifth (`src/lib/device/kit-voices.ts`); velocity as level; release cuts the sample; CC123 and a
disconnect cut everything; notes outside C4–C5 play nothing. `useKitPlayer` decodes the kit ahead
while the MD-7 is connected, and `useMonitor` hands each message to subscribers as it arrives, so a
tap shorter than a render still plays. Check M14 in the hardware pass compares it with the unit.

## 15. Use tags to find samples and build kits

Batch import made tags visible, but nothing builds a kit from them. [tagging.md](tagging.md)
proposes three phases: tidy tags and search with several at once; add roles (kick, snare, hat…)
and fill the 13 kit keys from a tag and a layout; then tag crates on the Kit screen. All ten
decisions were taken as recommended on 2026-12-04. Phase 1 is built: tags compare without case
(database v5 folds existing ones), tag chips require and exclude several tags at once, a tag
manager renames, merges and deletes tags and offers likely duplicates, and slices inherit the
loop's tags. Phase 2 is built too (`tagging.md` §12): roles suggested from names on import,
role and kind filters in the Library, and Fill from tags on the Kit screen, which fills the 13 keys
from a tag and a layout, with Swap on each key. Phase 1a is built too (`tagging.md` §4.1): one
Tags… picker in each Library row, the detail pane, the ticked bar, the import tray (after the
import) and the slot and kit key menus, and a line that says what tags are for while there are
none. Phase 2b is built too (`tagging.md` §13): sound features, Swap by sound and More like
this in the Library, with an accuracy test for suggesting roles from sound; those suggestions wait
for that test to pass on real drums. Phase 3 is built too (`tagging.md` §14): the Kit screen's
crate narrows to one tag or role of the samples behind the Set's slots. Left: running the accuracy
test on real drums to switch sound suggestions on, and the Slots table's tags and one filter bar
(§4.2).

## 16. Open your own DX7 and Juno-106 banks

[bank-import.md](bank-import.md) plans opening `.syx` files, headerless DX7 voice memory and zips
of them as your banks in the libraries view, beside the bundled collections, in packages IMP0–IMP4.
IMP1 (the readers) and IMP2 (the store) can run at the same time once IMP0's types are in. No new
package is needed.

## 17. Tags from the metadata in sample files

[import-metadata.md](import-metadata.md) plans reading genre and keywords from WAV and AIFF
metadata as tags on import, then tempo and key from loop chunks. Phase 1 needs WP0 to add
`music-metadata` first.

## Not on this list

- **Needs the unit:** the hardware checklist (`testing.md` §6) and the boot questions it settles
  (`v1-spec.md` §12 Q1–Q2), and a Web Serial experiment with Board A's debug console
  (ref 02 §6), which can dump state and the screen but has no stable reply format.
- **Firmware work itself:** the changes in the upstream issue, which happen in the firmware
  repository rather than here.
