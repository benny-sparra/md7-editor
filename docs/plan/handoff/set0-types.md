# SET0: Sets shared types and fakes

Start this only after `feat/ui-iteration-1` is merged into `main`.

You're laying the foundation for Sets in the MD-7 editor: many named, editable collections kept in
the browser, applied to a card folder. This package plays the WP0 role for Sets: it owns the shared
types every later package builds against.

## Read first

- `AGENTS.md`, `docs/plan/work-packages.md` ("Rules for every package").
- `docs/plan/sets.md` (the proposal) and `docs/plan/sets-build.md` (this phase), especially §2
  (decisions) and §3 (the types).
- `src/lib/workspace/types.ts`, `src/lib/device/types.ts`, `src/lib/device/real-device.ts`,
  `src/lib/device/emulated-device.ts`, `src/test/fixtures/cards.ts`.

## Build

1. **`src/lib/sets/types.ts`:** `SetId`, `SetRecord`, `SetVersion` and `SetStore` as in
   `sets-build.md` §3, with doc comments.
2. **`src/lib/sets/memory-set-store.ts`:** `MemorySetStore implements SetStore`. Keep 20 versions
   per Set, `usedBy` from the values of `files`, `subscribe` called after every change.
3. **`src/lib/workspace/types.ts`:** add the optional `sha256` to `LibrarySample.md7`. Fill it in
   `MemorySampleLibrary.add` and `OpfsIdbSampleLibrary.add` (a one-line change in each; the
   contract test gets a case for it).
4. **`src/lib/device/types.ts`:** add `readonly sets: SetStore` to `Device`, and pass a
   `MemorySetStore` from both `createRealDevice` and `createEmulatedDevice`. SET3 swaps the real
   device to the IndexedDB store.
5. **`src/test/fixtures/sets.ts`:** `emptySet()`, `typicalSet()` built from `typicalCard()`, and
   `libraryFromCard(card)` that fills a `MemorySampleLibrary` with the card's WAVs and returns the
   `files` map.
6. **`docs/plan/architecture.md` §5:** add the Sets rows from `sets-build.md` §5.

## Done when

- `MemorySetStore` has tests for versions (capped at 20), `usedBy`, remove leaving the Library
  alone, and `subscribe`.
- The fixtures have a test that `typicalSet().files` covers every file its manifest uses.
- `npm run check` passes. The work is committed, pushed, and has a PR to `main`.

## Don't

- Don't build the IndexedDB store, sync, hooks or UI.
- Don't change `CardSnapshot` or `CardSnapshotStore`.
