# WP2: Card I/O adapters

You're building the adapters that let the MD-7 editor read and write an SD card folder from the
browser, behind the `CardStore` interface WP0 created.

## Read first

- `AGENTS.md`, `docs/plan/work-packages.md` ("Rules for every package") and
  `docs/plan/architecture.md` §3 and §5.
- `docs/reference/06-board-c-storage-sd-nvs.md` §3 (listing) and §6 and §8 (manifest writes, card
  handling).
- What WP0 gives you:
  - `src/lib/card/card-store.ts`: the `CardStore` interface, `CardEntry`, `CardStoreError` with its
    codes (`not-found`, `not-allowed`, `read-only`, `quota`, `invalid-path`, `not-a-file`,
    `not-a-folder`, `unknown`), and `normaliseCardPath`, `parentPath`, `baseName`.
  - `src/lib/card/memory-card-store.ts`: `MemoryCardStore`, the reference behaviour. Read its tests
    in `memory-card-store.test.ts` first: your stores must behave the same way.
  - `src/lib/card/types.ts`: `MANIFEST_PATH` and `MANIFEST_TMP_PATH`.
  - `src/test/fixtures/cards.ts`: fixture cards as `[path, data][]` lists.
  - `e2e/support/card.ts`: `seedCard(page, fixture)`, which writes a fixture card into OPFS and
    makes `showDirectoryPicker` return it.

## Build, in `src/lib/card/adapters/` (you own this folder)

1. **`fsa-card-store.ts`:** `FsaCardStore` over a `FileSystemDirectoryHandle`, plus
   `openCardWithPicker()`, which calls `showDirectoryPicker({ mode: 'readwrite', id: 'md7-card' })`
   and returns a store, or `null` if the user cancels (`AbortError`).
   - Paths go through `normaliseCardPath` and are relative to the root.
   - `list` returns entries in the handle's own order; don't sort.
   - `readRange` uses `File.slice`, so reading WAV headers doesn't load whole files.
   - `write` creates missing folders and uses `createWritable()`.
   - `rename` uses `FileSystemFileHandle.move()` where it exists, and otherwise copies, then
     removes the source.
   - `writable` reflects `queryPermission({ mode: 'readwrite' })`.
   - Map `NotAllowedError` to `not-allowed`, `NotFoundError` to `not-found`,
     `QuotaExceededError` to `quota`, `TypeMismatchError` to `not-a-file` or `not-a-folder`, and
     anything else to `unknown`, keeping the original as `cause`.
2. **`opfs-card-store.ts`:** `OpfsCardStore`, which opens a sub-folder of
   `navigator.storage.getDirectory()` and reuses `FsaCardStore` over it. The app's demo card will
   use it.
3. **`save-manifest.ts`:** `saveManifest(store, text)` writes `load_info.json.tmp`, then renames it
   over `load_info.json`, matching the firmware's atomic write (ref 06 §6). If any step fails, the
   original `load_info.json` is left untouched, the temp file is removed where possible, and the
   error is rethrown.
4. **`capabilities.ts`:** `cardSupport()` returns `{ picker: boolean, opfs: boolean, move: boolean }`,
   so the UI can show its "use Chrome or Edge" message.

## Testing

WP0 didn't provide an OPFS shim, and jsdom has no File System Access API. So:

- Write the contract tests once, as `describeCardStore(name, makeStore)` in
  `adapters/card-store-contract.ts`. Run them in Vitest against `MemoryCardStore` and against
  `FsaCardStore`.
- For `FsaCardStore` in Vitest, write a small in-memory fake of `FileSystemDirectoryHandle` and
  `FileSystemFileHandle` in `adapters/test/fake-fs-handle.ts`. Cover the parts the store uses:
  `entries`, `getDirectoryHandle`, `getFileHandle`, `removeEntry`, `getFile`, `createWritable`,
  optional `move` and the permission methods. Let each fake method be set to throw a named
  `DOMException`, so the error mapping and the atomic save failure paths can be tested.
- The real browser path is covered later: WP9's journeys open a `seedCard` card through
  `openCardWithPicker`, which runs `FsaCardStore` against real OPFS handles in Chromium. Don't add
  Playwright tests here; the e2e build only serves the app.

## Done when

- The contract suite passes for `MemoryCardStore` and for `FsaCardStore` on the fake handle,
  including with and without `move()`.
- The atomic save is tested, including a failure at the write step and at the rename step.
- Every DOM error name above maps to its `CardStoreError` code.
- `npm run check` passes. The work is committed, pushed, and has a PR to `main`.

## Don't

- Don't build the read-only upload or zip fallback. It's deferred (plan README §2).
- Don't change `CardStore`, `MemoryCardStore` or other packages' folders. If the interface needs to
  change, stop and describe the change in your report instead.
- Don't add dependencies.
