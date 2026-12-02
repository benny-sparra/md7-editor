# WP2: Card I/O adapters

You're building the adapters that let the MD-7 editor read and write an SD card folder from the
browser. First read `AGENTS.md`, `docs/plan/work-packages.md` ("Rules for every package"),
`docs/plan/architecture.md` §3 (`CardStore`) and `docs/reference/06-board-c-storage-sd-nvs.md` §3
and §8.

## Build, in `src/lib/card/adapters/` (you own this folder)

1. **`fsa-card-store.ts`:** `FsaCardStore` over a `FileSystemDirectoryHandle`, plus
   `openCardWithPicker()`, which calls `showDirectoryPicker({ mode: 'readwrite', id: 'md7-card' })`.
   - Paths are `/`-separated and relative to the root.
   - `readRange` uses `File.slice` so that reading WAV headers doesn't load whole files.
   - `write` uses `createWritable()`.
   - `rename` uses `FileSystemFileHandle.move()` where it exists, and otherwise copies then
     removes.
   - Map `NotAllowedError`, `NotFoundError` and `QuotaExceededError` to typed error codes.
2. **`opfs-card-store.ts`:** `OpfsCardStore`, the same contract over
   `navigator.storage.getDirectory()` plus a sub-folder. It is used by Playwright and by an
   in-app demo card.
3. **`save-manifest.ts`:** `saveManifest(store, text)` writes `load_info.json.tmp`, then renames it
   over `load_info.json`, matching the firmware's atomic write (ref 06 §6). On failure it leaves the
   original untouched and removes the temp file.
4. **`capabilities.ts`:** `cardSupport()` returns
   `{ picker: boolean, opfs: boolean, move: boolean }`, so the UI can show its "use Chrome or Edge"
   message.

Reuse `MemoryCardStore` from WP0 as the reference behaviour. Write one shared contract test suite,
run it against Memory and OPFS (Vitest with an OPFS shim if WP0 provides one; otherwise in a
Playwright `@chromium` test), and run the FSA store through the Playwright OPFS-handle helper.

## Done when

- The contract suite passes for every store.
- The atomic save is tested, including a simulated failure partway through.
- `npm run check` passes. The work is committed, pushed, and has a PR to `main`.

## Don't

- Don't build the read-only upload or zip fallback. It's deferred (plan README §2).
- Don't touch `CardStore` itself, `MemoryCardStore`, or other packages' folders. Don't add
  dependencies.
