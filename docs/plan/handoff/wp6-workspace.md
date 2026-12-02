# WP6: Workspace store (IndexedDB + OPFS)

You're building the MD-7 editor's local workspace: a sample library and saved card state kept in the
browser, so the editor is useful without the SD card inserted. First read `AGENTS.md`,
`docs/plan/work-packages.md` ("Rules for every package"), `docs/plan/README.md` §3 (the storage
decision) and `docs/plan/architecture.md` §3 (`SampleLibrary`).

## Build, in `src/lib/workspace/` (you own the implementations; the interfaces come from WP0)

1. **`db.ts`:** the IndexedDB schema through `idb`. Database `md7-editor`, versioned, with stores:
   - `samples` (key: content hash; indexes: name, tag)
   - `cardSnapshots` (key: card label plus manifest hash, for diff and undo)
   - `patchMeta` (favourites and notes per patch index)

   Include a migration runner with a test that upgrades a v1 database.

2. **`opfs-blobs.ts`:** store and read binary files under OPFS `samples/<hash>/original.<ext>` and
   `samples/<hash>/md7.wav`, written in chunks with `createWritable()` and deleted with the record.
3. **`sample-library.ts`:** `OpfsIdbSampleLibrary implements SampleLibrary` (interface in WP0's `types.ts`), combining 1 and 2.
   - Hash content with SHA-256 using `crypto.subtle`.
   - Importing a file that's already stored returns the existing record.
   - `usage()` uses `navigator.storage.estimate()` and `persisted()`.
   - Add `requestPersistence()`.
4. **`memory-sample-library.ts`:** an in-memory fake with the same behaviour, for hook tests.
5. **`patch-meta.ts`** and **`card-snapshots.ts`:** small repositories over the stores in 1.

Use `fake-indexeddb` in Vitest. Exercise OPFS through the WP0 shim or a Playwright Chromium test.

## Done when

- A shared contract test passes for both libraries.
- There are tests for dedupe, delete-cleans-both-stores, the migration, and the snapshot diff
  input.
- `npm run check` passes. The work is committed, pushed, and has a PR to `main`.

## Don't

- Don't put WAV bytes in IndexedDB or `localStorage`.
- Don't build UI, add dependencies or edit other packages' folders.
