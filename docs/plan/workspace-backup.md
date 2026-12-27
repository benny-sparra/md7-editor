# Back up and restore the workspace

Status: built 2026-12-27, all four choices as recommended (§8). No new packages.

Everything the user makes lives in IndexedDB and OPFS for one origin. Clearing site data, changing
computer or moving the site to another domain loses it. A Set exports as a zip and the Library's
MD-7 copies export as a zip, but neither carries tags, roles, edit recipes, versions or patch edits.

## 1. What the browser keeps

Checked against `main` (18b7966):

| Data                                                                | Where                | In the backup                            |
| ------------------------------------------------------------------- | -------------------- | ---------------------------------------- |
| Samples: name, source, tags, role, date added, edit recipe          | `samples`            | Yes                                      |
| Sample audio: the original and the MD-7 copy                        | OPFS `samples/<id>/` | Yes, both                                |
| Starred card files                                                  | `sampleFavourites`   | Yes                                      |
| Sets, with name, origin and last apply                              | `sets`               | Yes                                      |
| Up to 20 saved versions of each Set                                 | `setVersions`        | Yes                                      |
| Patch favourites, tags, Juno-106 and DX7 edits                      | `patchMeta`          | Yes                                      |
| Card snapshots: manifests seen on each card                         | `cardSnapshots`      | Yes: small text, and the undo for a card |
| The active Set's id                                                 | `localStorage`       | Yes                                      |
| Language, loop, snap and help switches, visit counting              | `localStorage`       | No (decision 1)                          |
| `tagKeys`, `sampleIds`, `revision`, `manifestHash`, OPFS file names | Derived              | No: worked out again on restore          |

The original is needed: editing an edited sample again starts from it (`use-sample-edit.ts`).

## 2. The file

`MD7-backup-2026-12-27-1405.zip`, holding:

- `workspace.json`: `{ format: 'md7-editor-backup', version: 1, createdAt, samples, sets, … }`.
- `audio/<sha256>.<ext>`: each distinct file once. Slices of one loop share an original, and a WAV
  that needed no conversion is its own MD-7 copy, so this is often well under the space used.

Each sample names its two audio files by hash. Every entry is stored, not compressed: WAVs
barely shrink, and it lets restore read one file at a time and rules out zip bombs.

The version is the backup's own, not the database's. A newer one is refused with "made by a newer
version of the editor". A later change to the format adds a step that upgrades older files.

## 3. Large libraries

- **Backup** reads one audio file at a time through `fflate`'s streaming `Zip` (0.8.4 writes zip64,
  so over 4 GiB works) and gathers the output in a `Blob`, which the browser can keep on disk.
  `Device.download` accepts a `Blob` as well as bytes.
- **Restore** never reads the whole file. `fflate`'s reader needs all of it in memory, so a small
  reader in `src/lib/workspace/` finds the directory at the end of the file and takes each entry
  with `File.slice()`. It handles stored entries only, with zip64.

## 4. Restoring safely

The file is untrusted. In order, before anything is written:

1. Read the directory. Refuse a file that isn't a zip, has too many entries, has an unsafe path
   (`safePath`, exported from `read-set-zip.ts`), a compressed or encrypted entry, a repeated name,
   or an entry that runs past the file or overlaps another.
2. Check the size of `workspace.json`, then read and parse it.
3. Validate every record field by field, building new objects from known fields only: hashes, ids,
   finite numbers, known roles and edit kinds, manifests through `parseLoadInfo`, patch edits
   through `junoFromHex` and `dx7FromHex`, tags through `normaliseTags`. One bad record refuses the
   file: an editor backup never has one, and half a restore is hard to notice.
4. Check that every audio file named is there and within the limits, and that the new ones fit in
   the space the browser allows.
5. Show what the file holds and ask before going on.

Then the writes, with nothing visible until the last step:

6. Each new sample's audio is read, checked against its hash, parsed with `readWavInfo` (the
   header, not the file's own claim, decides its format) and written to OPFS.
7. One IndexedDB transaction across every store adds the records. It all lands or none of it does.

If anything fails, the audio folders written in step 6 are removed and the workspace is as it was. A
crash in between leaves only folders no record points to; restoring again reuses them. A Web Lock
stops two tabs restoring at once.

Limits, as constants tests can lower: 100,000 entries, 32 MiB for the zip's directory, 128 MiB for
`workspace.json`, 512 MiB for one audio file. The total is bounded by the browser's storage quota, not by memory. Backup checks the
same limits, so it can't make a file restore would refuse.

## 5. What a restore does to what's already here

A restore only adds (decisions 2 and 3):

- **Samples** match by content. One already here keeps its name, role and date, gains the backup's
  tags, and takes its role if it has none.
- **Sets** match by id. An identical one is left alone, and one that differs is added beside it as
  `Name (2)` with its versions. Restoring the same file again doesn't add a third.
- **Patches** gain the backup's favourite and tags; an edit here stays, and one only in the backup
  is added.
- **Starred files and card snapshots** are added. The later date wins for a snapshot in both.
- **The active Set** becomes the backup's only when no other Set was here.

One exception: a first visit makes an example Set by itself. If it was never changed, a restore that
brings Sets removes it and its samples, and any of those samples the backup also has come back as
the backup has them. So a clean browser ends up matching the old one.

After a restore the page reloads, since many screens read the workspace once when they open. Unsaved
edits are saved first.

## 6. Where it lives

The **Local storage** section of the editor settings, under the space used, has **Back up** and
**Restore backup…**. No new panel. Pressing either closes the settings, which would cover what follows, and
the header keeps the work going.

- **Back up** shows its progress in a toast, then downloads. Samples whose audio is missing or
  damaged are left out and named, rather than stopping the backup.
- **Restore backup…** opens the file picker, then a dialog with the backup's date and what it holds. It
  can't be closed while it writes. A refused file gives a `role="alert"` with the reason.
- Both are native buttons, so the keyboard route is Tab and Enter. A disabled one says why.
- The emulator offers neither, as it keeps its Sets in memory.

## 7. Files and tests

- `src/lib/workspace/`: `backup-format.ts` (the record and its validation), `stored-zip.ts` (the
  writer and reader), `backup.ts` (both directions, loaded when first used), `backup-errors.ts`
  (codes and limits). The `useBackup` hook and `src/components/shell/workspace-backup.tsx`.
- **Unit:** a round trip into an empty workspace compares every store and every audio byte; restores
  over existing work; failures while writing audio and records leave the workspace unchanged; hostile
  zips and records for each refusal in §4.
- **Rendered and axe:** the buttons, the dialog, progress, results and the alerts.
- **Playwright:** `e2e/workspace-backup.e2e.ts` backs up samples, tags, a Set and a patch edit,
  restores them in a new browser context and compares both workspaces.

Tried by hand once in Chromium with a 1.2 GB library: about 7 seconds each way, with the page's
memory under 200 MB. A zip over 4 GiB was read back outside the browser.

The text is in every locale. `e2e/i18n-layout.e2e.ts` checks the buttons and the dialog fit in each.

## 8. Decisions

All four decided as recommended on 2026-12-27.

1. **What goes in:** everything in §1 without the browser's own preferences, or with them?
   **Recommend without**: they take seconds to set, and a restore that changes the language would
   surprise.
2. **Merge or replace:** only add, replace everything, or offer both? **Recommend only add**: it
   can't lose work, and in an empty browser the result is the same.
3. **A Set changed on both sides:** keep both, the backup's as `Name (2)`, or keep whichever was
   saved last? **Recommend keep both.**
4. **Where it lives:** the editor settings' Local storage section, New set's menu on Home, or
   restore in both? **Recommend the settings**: it's about the whole workspace, not one Set.
