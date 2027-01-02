# Build plan

Status: draft, 2026-12-02. This plan covers how to build what `docs/v1-spec.md` describes. Hardware
facts come from `docs/reference/`.

| Doc                                                    | Contents                                                                                      |
| ------------------------------------------------------ | --------------------------------------------------------------------------------------------- |
| [README.md](README.md)                                 | Approach, browser policy, local storage decision, phases                                      |
| [architecture.md](architecture.md)                     | Layers, interfaces between them, folder ownership                                             |
| [testing.md](testing.md)                               | How to test without an MD-7: fakes, fixtures, virtual device, firmware conformance            |
| [work-packages.md](work-packages.md)                   | The work split into packages, with dependencies and order                                     |
| [handoff/](handoff/)                                   | One ready-to-paste prompt per work package for a separate session                             |
| [sets.md](sets.md)                                     | Proposal: many editable Sets, a shared sample Library, and syncing to the device              |
| [sets-build.md](sets-build.md)                         | Build plan for Sets on card folders: decisions, shared types, SET0–SET4                       |
| [sysex-sync.md](sysex-sync.md)                         | Proposal: MD-7 SysEx protocol, two-way editing, USB sync, many sets per card, screen mirror   |
| [edited-patch-on-device.md](edited-patch-on-device.md) | Edited Juno-106 and DX7 patches on the card, for the MD-7 to play: built, and tried on a unit |
| [sequencer.md](sequencer.md)                           | Proposal: edit and keep the MD-7's sequencer and Drum Looper patterns over SysEx              |
| [power-in-midi-test.md](power-in-midi-test.md)         | Test plan: MIDI over the Power In port, for one cable that carries power and data             |
| [recording.md](recording.md)                           | Record a microphone or audio interface into the Library: built                                |
| [unblocked-work.md](unblocked-work.md)                 | Work that needs neither a device nor new firmware                                             |
| [tagging.md](tagging.md)                               | Proposal: tidy tags, add roles, and build kits from tags                                      |
| [tagging-comparison.md](tagging-comparison.md)         | Research: how other tools tag, and changes to ours                                            |
| [sample-sources.md](sample-sources.md)                 | Research: importing sounds from Freesound and other free libraries                            |
| [sound-library.md](sound-library.md)                   | Built, then removed: a library of other people's DX7 voices                                   |
| [bank-import.md](bank-import.md)                       | Shelved: open your own DX7 and Juno-106 banks                                                 |
| [side-slot-ideas.md](side-slot-ideas.md)               | Ideas: using the MD-7's two side slots in the design                                          |
| [workspace-backup.md](workspace-backup.md)             | One file that backs up and restores everything the browser keeps: built                       |

## 1. Approach: headless first, look later

Build the editor "white label" first: all the behaviour as plain TypeScript and headless React
hooks, then a deliberately plain UI, and only then the visual design.

- Domain logic lives in `src/lib/` and knows nothing about React or the DOM.
- The browser and the device are reached only through **adapter interfaces** (`CardStore`,
  `MidiAccess`, `SampleLibrary`). Each one has a real implementation and a fake. The fakes are
  what we test against until the unit arrives, and they stay as the test doubles afterwards.
- Hooks in `src/hooks/` expose state and actions with no markup. The UI is a thin layer over them,
  so a redesign only touches `src/components/`.
- Validation and other library code return **codes and data, never sentences**. The UI turns codes
  into text with `t()`. This keeps `src/lib/` free of i18n and stops parallel sessions from all
  editing `en-GB.ts`.

## 2. Browser policy: Chromium first

Chromium (Chrome, Edge) is the target. Firefox is best effort.

- **Why:** the best card flow needs the File System Access API (`showDirectoryPicker` with write
  access), which only Chromium has. Firefox's Web MIDI also sits behind a site-permission add-on.
  Building a full fallback flow first would slow down v1 for a minority of users.
- **What this means:**
  - Features may assume File System Access and Web MIDI. When an API is missing, the app shows a
    clear "use Chrome or Edge" message rather than half working.
  - The read-only folder upload with zip download (spec §3) moves **after v1**. The `CardStore`
    interface keeps room for it.
  - Playwright: every journey runs in Chromium. Firefox runs only tests tagged `@smoke` (the app
    loads and explains what's unsupported). This needs a config change and an `AGENTS.md` update,
    both in WP0.
- The spec's acceptance criterion 6 (the full flow in Firefox) is deferred to match.

## 3. Local storage: IndexedDB plus OPFS

The v1 spec only kept small preferences in `localStorage`. Plan to keep a **local workspace** in the
browser as well, so the editor is useful without the card inserted.

| Data                                                                          | Store                                                | Why                                                                                                                                     |
| ----------------------------------------------------------------------------- | ---------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| WAV bytes (imported originals and converted MD-7 files)                       | **OPFS** (Origin Private File System)                | Built for large binary files, fast to read and write in chunks, and it doesn't load whole files into memory the way IndexedDB blobs can |
| Sample metadata (name, source, format, length, tags, OPFS path, content hash) | **IndexedDB**                                        | Indexed queries (search, by tag), transactions, and it survives reloads                                                                 |
| Card snapshots (last-opened `load_info.json` per card, for "what changed")    | IndexedDB                                            | Small JSON, keyed by card                                                                                                               |
| Favourites, patch tags, UI preferences                                        | IndexedDB (patch data) and `localStorage` (UI prefs) | Small                                                                                                                                   |

What the workspace enables:

- **A sample library that outlives the card.** Import and convert once, then reuse the result on any
  card or kit.
- **Edits staged before the card is inserted.** Prepare a kit and its slots, then "apply to card"
  later.
- **Diff and undo against the last-seen card**, and a backup that doesn't need a zip download.

Rules:

- **The card stays the source of truth** for what the device will do. The workspace is a staging
  area, and "apply to card" always re-validates against the card's real contents.
- Call `navigator.storage.persist()` the first time the user imports samples, and show usage
  against `navigator.storage.estimate()`.
- Store data and metadata as a versioned schema with migrations from day one.
- Use the small `idb` wrapper for IndexedDB and plain OPFS APIs for files, both behind
  `SampleLibrary` / `WorkspaceStore` interfaces with in-memory fakes for unit tests.
- Firefox and Safari also have OPFS and IndexedDB, so this part isn't Chromium-only.

## 4. Phases

| Phase                  | Output                                                                                                                                                 | Where                       |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------- |
| 0. Foundations         | Interfaces and shared types, fakes, fixture generators, test helpers, new dependencies, Playwright and `AGENTS.md` changes                             | This session (WP0)          |
| 1. Domain and adapters | Card model and validation, WAV codec, card I/O, MIDI parsing and the virtual MD-7, patch and param data, workspace store, firmware conformance harness | Parallel sessions (WP1–WP7) |
| 2. Headless hooks      | `useCard`, `useSlots`, `useKit`, `useImport`, `useMonitor`, `usePatches`, `useWorkspace`                                                               | One session (WP8)           |
| 3. First-pass UI       | Simple screens for every v1 feature using the site-inspired tokens (§5), e2e journeys in Chromium                                                      | One or two sessions (WP9)   |
| 4. Design              | Visual design and UX polish                                                                                                                            | Later                       |
| 5. Hardware pass       | Run `hardware-pass.md` when the unit arrives                                                                                                           | You plus a session          |

Phase 0 must be merged before phase 1 starts, because every package builds on its interfaces.
`work-packages.md` lists who owns which files.

## 5. First-pass look: take cues from machdevices.com

The plain UI in phase 3 borrows the marketing site's look, so the editor feels like part of the
same product family from the start. Captured from https://machdevices.com/collections/all on
2026-12-02:

| Token            | Site value                                                             | Use in the editor                                                               |
| ---------------- | ---------------------------------------------------------------------- | ------------------------------------------------------------------------------- |
| Background       | pure black `#000000`                                                   | app background                                                                  |
| Text             | white at 75 % opacity (`rgb(255 255 255 / 0.75)`); headings full white | body and heading text                                                           |
| Surface / button | `#121212`                                                              | panels, buttons                                                                 |
| Button text      | pale mint `#d7efeb`                                                    | primary actions                                                                 |
| Accent           | teal `#4a8e7c` (logo underline)                                        | focus rings, selection, active pads                                             |
| Typeface         | Zilla Slab 500 and 700 (Google Fonts), slight letter spacing (~0.04em) | all text, with a monospace for numbers, paths and bytes                         |
| Corners          | 0 px radius everywhere                                                 | sharp, flat controls                                                            |
| Imagery          | large grey product photos of the discs                                 | an outline drawing of the MD-7 key bed and discs for the kit editor and monitor |

These go in as theme tokens in `src/index.css`, so the later design phase can change them in one
place. A light theme is not planned for the first pass.

This is visual influence only: the editor is not an official Mach Devices product. It doesn't use
their logo or wordmark and doesn't present itself as theirs.
