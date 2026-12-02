# WP8: Headless hooks and the device provider

Start this only after WP1–WP6 are merged into `main`.

You're building the state layer of the MD-7 editor: React hooks with no markup that the UI will sit
on. First read `AGENTS.md`, `docs/plan/work-packages.md` ("Rules for every package"),
`docs/plan/architecture.md`, `docs/plan/testing.md` §3 (emulator mode) and `docs/v1-spec.md`
§4–8. Then read the merged code in `src/lib/`.

## Build

1. **`src/lib/device/`:** `DeviceProvider` and `useDevice()`, which supply `CardStore` factories,
   `MidiAccess` and `SampleLibrary`.
   - A `createRealDevice()` and a `createEmulatedDevice()`. The emulated one uses
     `VirtualMidiAccess`, the OPFS demo card seeded from `typicalCard()`, and
     `MemorySampleLibrary` or OPFS.
   - Emulator mode is chosen by `?emulator=1`, or by default in `import.meta.env.DEV`. Make sure
     production builds tree-shake it out.
2. **`src/hooks/`**, each returning `{ state, actions }`, with no JSX or strings:
   - `useCard`: open, close, rescan, load the manifest, probe WAVs lazily, validation issues,
     dirty state, save, backup.
   - `useSlots`: slot list rows, assign, replace, clear, trim, tune.
   - `useKit`: 13 pads, assign, clear.
   - `useImport`: a queue of files that are converted and stored in the library, with progress.
   - `useMonitor`: input selection, auto-detect, live state from the WP4 reducer.
   - `usePatches`: search, bank filter, favourites, notes.
   - `useWorkspace`: storage usage, persistence request, snapshots.
   - `useAudition`: Web Audio playback of a slot or library sample with trim and transpose.

## Done when

- Every hook has `renderHook` tests over the fake adapters, including error paths (permission
  denied, card removed mid-save, quota exceeded).
- `npm run check` passes. The work is committed, pushed, and has a PR to `main`.

## Don't

- Don't build components, add locale strings, or change `src/lib/` modules owned by other packages.
  Describe any interface change you need in the PR instead.
