# Batch import: the missing parts

Status: decided 2026-12-04 (§10, all as recommended). Item 2 of [unblocked-work.md](unblocked-work.md). No WP0 shared type
changes and no new packages (§8).

## 1. What already exists

Checked against the code on `main` (a3fcd76):

| Piece                                        | Where                                                          | Notes                                                                                                                                |
| -------------------------------------------- | -------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| Many files, zips, a picked or dropped folder | `import-panel.tsx`, `expandSources` in `sample-bundle.ts`      | Folders are walked with the entry API on drop, `webkitdirectory` on pick. Zips are expanded; non-audio files are counted and skipped |
| Queue with per-file status                   | `useImport`                                                    | One file at a time: queued → converting → storing → done / error, with an error code per file and a progress bar                     |
| Same file twice is stored once               | `SampleLibrary.add`                                            | Keyed by SHA-256 of the original. A repeat returns the existing sample, and the queue marks it **done**, the same as a new one       |
| Tags                                         | `ImportOptions.tags`, `SampleLibrary.update`, `SampleQuery`    | **API only.** Nothing in the UI sets, shows or filters tags                                                                          |
| Fill free slots in order                     | "Add to slots" in the import tray, "Add all" in the Library    | Every new sample goes to `samples/` on the card via `useSlots.assignSample` and `cardFileName`                                       |
| Unique card names                            | `cardFileName`                                                 | Stem cut to 16 characters, then `_2`, `_3`… until the first 20 characters are unique in the folder                                   |
| Card checks                                  | `validate.ts`                                                  | Warns `folder.over-limit` (> 32 entries) and `name.prefix-clash` after the fact                                                      |
| Slots on no kit key                          | Kit screen, **Unused** crate                                   | Lists every filled slot with no kit key                                                                                              |
| Library samples no Set uses                  | Library, "Used in N sets" on each row, "Remove unused samples" | Lists them in a confirm dialog before removing                                                                                       |

## 2. Which gaps are real

| Gap                                         | Real?  | Why                                                                                                                                                                                                       |
| ------------------------------------------- | ------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A. Tags from the folder a file came from    | Yes    | The folder path is thrown away (`expandSources` keeps the base name, the drop walker keeps `File`s, whose `webkitRelativePath` is empty). And with no tag UI, tags couldn't be seen or used anyway        |
| B. Say when a file was already there        | Yes    | `add` returns the old sample and the tray says Done                                                                                                                                                       |
| C. Bulk actions in the Library              | Yes    | Only one sample can be picked; the only bulk actions are "all shown" (add to slots, export) and "remove unused"                                                                                           |
| D1. Many names sharing 20 characters        | Yes    | Uniqueness is handled, but the cut drops what told the files apart: `Funky Groove Kick 01`…`12` become `Funky Groove Kic`, `Funky Groove K_2`, … so the device shows names that no longer match the files |
| D2. More than 32 entries in one card folder | Yes    | Everything goes to `samples/`. Placing 40 samples makes a folder the device's browser cuts off at 32 (slots still load by path, but the loader can't see the rest) and the card check then warns about it |
| E. Unused slots and unused samples report   | **No** | Both exist (§1). Slots also serve freeplay, the sequencer and the looper (ref 05 §2), so "on no kit key" can't be called unused on the card; the Kit screen's crate is the right place and already there  |

## 3. A. Tags from folders, and tags in the UI

**Where the path comes from.** `BundleSource` (in `sample-bundle.ts`, a WP6 file, not a WP0
type) gains an optional `path`: the file's path inside what was picked or dropped.

- Folder picker: `File.webkitRelativePath` (`Kits/808/kick.wav`).
- Drop: the entry's `fullPath` without its leading `/`. The walker wraps each `File` with it.
- Zip: the zip's stem, then the member's path (`Kits.zip` › `808/kick.wav` → `Kits/808/kick.wav`).
- Single files picked or dropped: no path, so no folder tags.

**Which folders become tags.** A pure `folderTags(path)` in `sample-bundle.ts`: every folder in
the path, outermost first (`Kits/808/kick.wav` → `Kits`, `808`), skipping `__MACOSX` and dot
folders. `normaliseTags` already drops repeats. (Decision 1.)

**Import panel.** Under the processing options, a **Tags** text field (comma-separated, added to
every file in the batch) and a **Tag with folder names** checkbox, on by default. The tray row
shows the tags a file got.

**Library.** A **Tag** select beside the search ("All tags" and every tag in the library, sorted),
which sets `SampleQuery.tag`. Each row and the picked sample's details list its tags; tags are
changed with the bulk actions (§5), which act on a single ticked sample as well as many. Search
text also matches tags (`matchesQuery`, WP6).

## 4. B. Already in the Library

`useImport` hashes the original first (`sampleId`, already exported from `samples-shared.ts`) and
asks `library.get(id)`. If the sample is there:

- the item gets a new status, `duplicate`, with the existing sample, shown as an **Already in
  Library** badge (with the stored name when it differs from the file name);
- conversion is skipped, so re-importing a big folder is quick;
- the batch's tags are added to the existing sample (`update` with the union), so importing a
  sorted folder again sorts samples already there (decision 2);
- "Add to slots" in the tray places duplicates too, since they are part of the batch, but each
  sample once, however many times its file appears in the tray.

The progress count treats `duplicate` as finished. The status is the hook's own type, not WP0's.

## 5. C. Selecting several Library samples

**Selection.** Each row gains a checkbox before the audition button. The checkboxes are one tab
stop (roving `tabindex`): ↑/↓ move, `Home`/`End` jump, `Space` toggles. The picked-sample radios
stay as they are. A header row has **Select all shown** (a tri-state checkbox) and the count.
Selection survives search and tag changes but only counts samples still shown; removing a sample
drops it from the selection. The actions live in `library-bulk.tsx`.

**Actions.** The "All shown" box becomes "Selected (n)" when anything is selected, else stays
"All shown (n)", so one set of buttons serves both:

- **Add to free slots** and **Export zip** (existing, now on the selection when there is one);
- **Add tag** (a text field and button) and **Remove tag** (a select of tags the selection has);
- **Remove** (selection only), behind the existing `ConfirmDialog` naming the count and the first
  names, stopping audition of any of them first. Samples used by a Set are listed in the dialog
  body, since removing them makes those Sets miss a sample (decision 3).

Each finished action announces through a toast (`role="status"`), errors `role="alert"`, as today.

## 6. D. Card names and folders for a big batch

**D1. Keep the part that tells names apart.** `sanitiseStem` keeps a trailing number when it has
to cut: the number (with the space, `_` or `-` before it, which it needs, so `Piano C4` isn't read
as a number) stays and the head is shortened to make room. `Funky Groove Kick 01` → `Funky Groove 01`… `Funky Groove 12`. A name with no trailing number
is cut as now, and clashes still get `_2`, `_3`.

**D2. Spill over at 32.** `assignSample` with no folder given puts a sample in `samples/` while it
has fewer than 32 entries (card files plus files written this session), then `samples-2/`,
`samples-3/`, … the first with room. A pure `sampleFolder(taken)` beside `cardFileName` picks the
folder; both stay under the 95-character path rule. (Decision 4.)

Neither changes a WP0 type. `useSlots` is WP8's; the loop-slicing session uses the same
`assignSample`, so its pieces spill over the same way. I'll leave a note in the shared notes folder.

## 7. Accessibility

- New fields and selects use `inputClass` and locale names; the bulk buttons say why they're
  disabled (`aria-describedby`), as "Add to slots" does now.
- The row checkboxes follow the AGENTS.md group rule (§5). `ACCESSIBILITY.md` gains the route.
- Rendered tests for names and the keyboard route; axe states for the import panel with tags and a
  duplicate, and the Library with a selection and the bulk remove dialog.
- No new animation.

## 8. Shared types and packages

None. `SampleQuery.tag`, `LibrarySample.tags` and `SampleLibrary.update` already cover tags;
`BundleSource`, `ImportSource` and the import item status are not WP0 types.

## 9. Tests

- Unit: `folderTags`, `expandSources` paths, `sanitiseStem` trailing numbers, `sampleFolder`,
  `useImport` duplicate and folder-tag paths, `useSlots` spill-over.
- Rendered: import panel tag field and badges; Library selection keyboard route and bulk actions.
- Playwright, `e2e/batch-import.e2e.ts`: pick a folder of six WAVs in two subfolders, see folder
  tags, import one again and see **Already in Library**, filter by tag, select two with the
  keyboard, tag them, remove them.

## 10. Decisions

All five decided as recommended on 2026-12-04.

1. Folder tags: every folder in the path, or only the one a file sits in? **Every folder.**
2. A duplicate gets the new batch's tags added? **Yes.**
3. Bulk actions: tag add and remove, remove, plus the existing add to slots and export applying to
   the selection? **Yes.**
4. Over 32 per folder: numbered spill folders (`samples-2/`), or a folder per tag
   (`samples/808/`)? **Numbered folders**: predictable, and a tag folder can still overflow.
5. Drop gap E as already built? **Yes.**
