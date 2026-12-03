# SET1: Set store (IndexedDB)

Start this only after SET0 is merged into `main`. It runs in parallel with SET2.

You're storing the MD-7 editor's Sets in the browser's IndexedDB workspace.

## Read first

- `AGENTS.md`, `docs/plan/work-packages.md` ("Rules for every package").
- `docs/plan/sets-build.md` §2 and §3.
- `src/lib/sets/types.ts` and `src/lib/sets/memory-set-store.ts` (SET0): build against them
  exactly.
- `src/lib/workspace/db.ts` (schema and `MIGRATIONS`) and `card-snapshots.ts` (a store in the same
  style).

## Build, in `src/lib/workspace/`

1. **`db.ts`:** migration v2 adding two stores:
   - `sets` (key `id`; index `bySample` on a stored `sampleIds` array, `multiEntry`; index
     `byUpdated` on `updatedAt`).
   - `setVersions` (key `[setId, savedAt]`; index `bySet` on `setId`).
2. **`set-store.ts`:** `IdbSetStore implements SetStore`. `put` writes the Set and a version in one
   transaction and trims versions beyond 20. `remove` deletes both in one transaction. Errors go
   through `toWorkspaceError`.
3. A shared contract suite in `src/lib/sets/set-store-contract.ts` (you may add this one file in
   SET2's folder), run against both `IdbSetStore` and `MemorySetStore`.

## Done when

- The contract suite passes for both stores, using `fake-indexeddb`.
- There's a test that a v1 database upgrades to v2 with its samples and snapshots intact.
- `npm run check` passes. The work is committed, pushed, and has a PR to `main`.

## Don't

- Don't wire the store into the device (SET3 does), and don't edit `types.ts` files.
- Don't try to fill `md7.sha256` for old samples in the migration: an upgrade can't read OPFS.
