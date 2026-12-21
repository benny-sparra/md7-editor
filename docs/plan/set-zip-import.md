# Import a Set from a zip

Status: built 2026-12-04, all six decisions as recommended (§10). Item 8 of
[unblocked-work.md](unblocked-work.md). One SET0 shared type change, approved (§8, decision 3); no
new packages.

## 1. What already exists

Checked against the code on `main` (7d53212):

| Piece            | Where                                            | Notes                                                                                                                                                                                                            |
| ---------------- | ------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Set as a zip     | `exportSetZip` in `src/lib/sets/export-zip.ts`   | `load_info.json` at the root, each WAV the manifest uses at its card path, from the Library's MD-7 copies. Downloaded by `useSets.exportZip` as `sanitiseStem(name).zip`, so a long name is cut to 16 characters |
| Card backup      | `buildBackupZip` in `src/lib/card/backup-zip.ts` | The same layout: the manifest plus every WAV it uses, as the card spells the paths                                                                                                                               |
| Card as a Set    | `importCard` in `src/lib/sets/import-card.ts`    | Takes any `CardStore`, its entries and a `LoadInfo`. Adds each WAV the manifest uses to the Library (card bytes as both original and MD-7 copy), reports `slot.file-missing` and `wav.unreadable`                |
| In-memory card   | `MemoryCardStore`                                | Takes `[path, bytes]` pairs, normalises paths (throws `invalid-path` on `..`), can be read-only                                                                                                                  |
| Unzipping        | `expandSources` in `sample-bundle.ts`            | `unzipSync` with a `filter`, keeping audio only. No size or count limits                                                                                                                                         |
| Manifest parsing | `parseLoadInfo`                                  | Gives `manifest.too-large` or `manifest.invalid-json` with an empty manifest, and warnings for the rest                                                                                                          |
| Checks on a Set  | `useSet` runs `validate()` on the active Set     | Out-of-range values, `path.invalid` (`..`, leading `/`, `:`), missing files and WAV rules show in the Set's checks panel on Home                                                                                 |
| Saving a new Set | `useSets.add`                                    | Saves, selects it, asks for persistent storage on the first Set                                                                                                                                                  |

So the shape in the brief holds: unzip into a read-only `MemoryCardStore`, then run `importCard`
unchanged. A Set zip, a card backup and a zip of a card folder are all "a card in a zip".

## 2. Entry point

**New set** on Home is a split button (decision 1, changed on review): its main part makes an
empty Set as before, and the attached arrow, **More set and card actions**, opens a menu (the
`RowMenu` popover) with **New set from card** and **New set from zip** (and, since, the two ways to open a card). New set from zip opens
the browser's file picker for one `.zip` straight away, through a hidden `<input type="file">`, as
the Library's import does. No explaining dialog first: unlike the card, picking a file grants
nothing and changes nothing.

Unlike **New set from card**, it works in every browser, since it needs no directory picker. A
menu item that can't run stays in the menu with `aria-disabled` and says why in its description:
New set from card without a directory picker or while the card is busy, New set from zip while a
zip is coming in.

While it runs, a toast with the turning disc says **Importing the zip…**, as the card import does.
When it's done the new Set is active and a toast says **Imported name as a new set.**, plus
**N files skipped.** when some couldn't be added. Their reasons are in the Set's checks panel,
which `validate()` fills as for any Set. A refused zip gives an error toast (`role="alert"`)
saying why (§4).

## 3. Name

The zip's file name without `.zip` (`808 Kit.zip` → `808 Kit`), trimmed; `Imported set` if that
leaves nothing. If a Set already has that name, ignoring case, the new one is `808 Kit (2)`,
`(3)`… (decision 2). Nothing is ever replaced: a re-import is a new Set, which the user can delete.

Because the export cuts names to 16 characters, a round trip would lose the end of a long name. The
export's file name should keep the whole name, with only characters that file systems refuse
(`/ \ : * ? " < > |` and control characters) replaced (decision 2).

## 4. Reading the zip safely

A pure `readSetZip(bytes)` in `src/lib/sets/read-set-zip.ts` (SET2's folder) returns
`{ store, entries, info, issues }` or throws a `SetZipError` with a code. Nothing is inflated until
the checks below pass, and `fflate` inflates a member into a buffer of its declared size, so the
declared sizes bound memory.

1. **The zip file itself** larger than 512 MiB: `too-large`, before it's read into memory. Not a
   zip (no end-of-directory record): `not-a-zip`.
2. **Entries**, counted in `unzipSync`'s `filter` before anything is inflated: more than 4096:
   `too-many-files`.
3. **Unsafe names**: any entry whose name, with `\` read as `/`, starts with `/`, has a drive
   letter (`C:`), a `..` segment or a NUL: `unsafe-path`, and the whole zip is refused. An export
   or a backup never has one, so a zip that does isn't worth half-importing.
4. **Where the root is**: `load_info.json` at the top. Failing that, if every entry (leaving out
   `__MACOSX/`) sits in one folder that holds `load_info.json`, that folder is the root, so a card
   folder zipped with the Finder or Explorer works too (decision 4). Otherwise: `no-manifest`.
5. **The manifest** is inflated alone first. Declared over 64 KiB (the firmware's limit), or
   `parseLoadInfo` gives an error-level `manifest.*` issue (`invalid-json`, `too-large`):
   `invalid-manifest`, and nothing is made. An empty Set from a broken manifest would only
   confuse. Warnings (`manifest.trailing-text`, `field-defaulted` and so on) go into `issues`.
6. **Only the files the manifest uses** are inflated, matched without case as on the card. Their
   declared sizes together over 512 MiB: `too-large`. Everything else in the zip (mic takes, other
   folders, `.DS_Store`) is left compressed and ignored.

The inflated files go into a read-only `MemoryCardStore` labelled with the Set's name. Then
`importSetZip(bytes, fileName, library, options)` runs `importCard` on it and returns
`{ set, issues }` with the manifest's warnings first, as card import does. A manifest slot whose
own path is unsafe (`../x.wav`) finds no file, so it comes back as `slot.file-missing`, and the
Set's checks show `path.invalid` for it through `validate()`; apply refuses to write it, as now.

The limits are constants in the module, so a test can lower them.

## 5. Tags

Imported samples get no tags, like samples from a card import (decision 5). The Set already holds
them together, and tagging is being thought about separately.

## 6. Hooks and components

- `useSets` gains `importZip(file: { name; arrayBuffer() })`, which reads, imports, picks the
  unique name and saves through the existing `save` (so the first Set still asks for persistent
  storage). Its `SetsAction` gains `'import'`; its result is `{ setId, name, issues }` or null.
- `toDeviceErrorCode` maps `SetZipError` to `sets.zip-<code>`, each with an `errors.sets.*`
  message in the locales.
- `SetsScreen` gets the button, hidden input and toasts. No new dialog.

## 7. Accessibility

- The button is a native button and the input is `hidden` with `tabIndex={-1}`, so the route is
  Tab to **New set from zip**, Enter or Space, then the browser's own picker. The input has an
  accessible name from the locale all the same.
- Progress is a `role="status"` toast, a refused zip a `role="alert"` toast. The disabled button
  says why in its description.
- No new animation beyond the existing turning disc, which already plays under `motion-safe:`.
- `ACCESSIBILITY.md`: Home gains the import route in its keyboard section.
- Axe: a rendered state of Home with the import running and with a refused-zip alert.

## 8. Shared types and packages

**SET0 (`src/lib/sets/types.ts`): `SetOrigin` gains `{ kind: 'zip'; fileName: string }`**, so a Set
can later say "Imported from 808 Kit.zip". Nothing reads `origin` in the UI yet, so the
alternative is to use `{ kind: 'new' }` and leave the type alone (decision 3).

No WP0 types change. `DeviceErrorCode` (WP8's `src/lib/device/errors.ts`) gains the
`sets.zip-*` codes; it's not a WP0 file. No new packages: `fflate` is already a dependency.

## 9. Tests

- Unit, `read-set-zip.test.ts`: round trip (export the fixture Set, import the zip, get the same
  manifest and the same MD-7 bytes behind every path); a card backup zip; a card folder zipped
  under one top folder, with `__MACOSX`; unused files not inflated or added; each refusal
  (`not-a-zip`, `too-large` for the file and for the declared total, `too-many-files`,
  `unsafe-path` for `../`, `/abs`, `C:\`, `no-manifest`, `invalid-manifest`); missing and broken
  WAVs as issues; an unsafe slot path in the manifest.
- Unit: the unique-name helper; the export file name keeping a long name; `toDeviceErrorCode`.
- Hook, `use-sets.test`: `importZip` saves and selects the Set with a unique name, and reports a
  refused zip as an `import` error.
- Rendered, `sets-screen.test.tsx`: the button's name and description, Tab and Enter reaching
  the picker, the done toast with skipped files, the alert for a refused zip.
- Axe: Home importing, and with the refused-zip alert.
- Playwright, `e2e/set-zip-import.e2e.ts`: seed a card, import it as a Set, export the Set, import
  the downloaded zip, see the new Set named after the file with the same sample count, and the
  apply check says the card already holds it. Then pick a zip with a `../` entry (built in the test
  with `fflate`) and see the alert.

## 10. Decisions

All six decided as recommended on 2026-12-04.

1. Entry point: a **New set from zip** button on Home, beside New set from card, opening the file
   picker straight away? Or also accept a `.zip` dropped on Home, or put it inside the New set
   from card dialog? **Recommend the button alone**: one keyboard route, works without the
   directory picker, and dropping can come later. _On review, both moved into a menu on New set's
   split button (§2)._
2. Name: the zip's file name, with `(2)`, `(3)` on a clash, never replacing a Set; and the export's
   file name keeps the whole Set name so the round trip keeps it? **Recommend yes to both.**
3. `SetOrigin`: add `{ kind: 'zip'; fileName: string }` (a SET0 change), or record zip imports as
   `{ kind: 'new' }`? **Recommend adding it**: it's additive, and it's the only record of where
   the Set came from.
4. Accept a zip whose manifest sits in one top folder (a zipped card folder), as well as at the
   root? **Recommend yes.**
5. Tags on imported samples: none, or the Set's name? **Recommend none**, like card import.
6. Limits: 512 MiB for the zip, 512 MiB for the files used, 4096 entries? **Recommend these**; a
   full kit of 102 one-minute stereo samples is about 1.1 GiB, which no real kit approaches, and a
   typical Set is under 50 MiB.
