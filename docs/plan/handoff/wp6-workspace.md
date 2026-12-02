# WP6: Workspace store (IndexedDB + OPFS)

You're building the MD-7 editor's local workspace: a sample library and saved card state kept in the
browser, so the editor is useful without the SD card inserted.

## Read first

- `AGENTS.md`, `docs/plan/work-packages.md` ("Rules for every package"), `docs/plan/README.md` §3
  (the storage decision) and `docs/plan/architecture.md` §3 and §5.
- What's already on `main`:
  - `src/lib/workspace/types.ts` (WP0): `LibrarySample`, `SampleQuery`, `StorageUsage`,
    `SampleLibrary`, `PatchMeta`, `PatchMetaStore`, `CardSnapshot`, `CardSnapshotStore`. Build
    against these exactly.
  - `idb` and `fake-indexeddb` are installed.
  - `src/lib/card/adapters/test/fake-fs-handle.ts` (WP2): an in-memory fake of
    `FileSystemDirectoryHandle` and `FileSystemFileHandle` (`FakeFileSystem`,
    `FakeDirectoryHandle`), with methods that can be set to throw. There's no other OPFS shim, and
    jsdom has no OPFS, so use this fake in your tests. Import it; don't copy or change it.
  - `src/test/fixtures/wav.ts`: `md7Wav` and `makeWav` for sample bytes.

## Build, in `src/lib/workspace/` (you own it, except `types.ts`)

1. **`db.ts`:** the IndexedDB schema through `idb`. Database `md7-editor`, versioned, with stores:
   - `samples` (key: content hash; indexes: name, tag)
   - `cardSnapshots` (key: card label plus manifest hash, for diff and undo)
   - `patchMeta` (favourites and notes per patch index)

   Include a migration runner, with a test that upgrades a v1 database.

2. **`opfs-blobs.ts`:** store and read binary files under `samples/<hash>/original.<ext>` and
   `samples/<hash>/md7.wav`, written with `createWritable()` and deleted with the record. Take the
   root directory handle as a parameter (default `navigator.storage.getDirectory()`), so tests can
   pass the fake.
3. **`sample-library.ts`:** `OpfsIdbSampleLibrary implements SampleLibrary`, combining 1 and 2.
   - Hash content with SHA-256 using `crypto.subtle`.
   - Importing a file that's already stored returns the existing record.
   - `usage()` uses `navigator.storage.estimate()` and `persisted()`; `requestPersistence()` calls
     `persist()`. Both cope with the API being missing.
   - If a write fails halfway, don't leave a record without its files, or files without a record.
4. **`memory-sample-library.ts`:** `MemorySampleLibrary`, an in-memory fake with the same
   behaviour, for hook tests in WP8.
5. **`patch-meta.ts`** and **`card-snapshots.ts`:** small repositories over the stores in 1,
   implementing `PatchMetaStore` and `CardSnapshotStore`.

## Done when

- One shared contract test suite passes for both sample libraries.
- There are tests for dedupe, delete cleaning both stores, a failed write leaving nothing behind,
  the migration, and snapshot listing per card.
- `npm run check` passes. The work is committed, pushed, and has a PR to `main`.

## Don't

- Don't put WAV bytes in IndexedDB or `localStorage`.
- Don't build UI, add dependencies or edit other packages' folders.
