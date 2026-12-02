# WP8: Headless hooks and the device provider

Start this only after WP1–WP6 are merged into `main`.

You're building the state layer of the MD-7 editor: React hooks with no markup, which the UI (WP9)
will sit on. Everything below the hooks already exists; your job is to compose it.

## Read first

- `AGENTS.md`, `docs/plan/work-packages.md` ("Rules for every package"),
  `docs/plan/architecture.md`, `docs/plan/testing.md` §3 (emulator mode) and `docs/v1-spec.md`
  §4–8.
- The merged library code you build on:
  - **Card (WP0–WP2):** `src/lib/card/` — `parseLoadInfo`, `serialiseLoadInfo`, the edit
    operations in `model.ts`, `validate` and `visibleEntries`; `adapters/` — `openCardWithPicker`,
    `OpfsCardStore.openFolder`, `saveManifest`, `cardSupport`, and `CardStoreError` codes.
  - **WAV (WP3):** `src/lib/wav/` — `readWavInfo` (with its `need-more` result for range reads),
    `md7Playable`, `convertToMd7`, `encodeMd7Wav`, `computePeaks`.
  - **MIDI (WP4):** `src/lib/midi/` — `WebMidiAccess`, `VirtualMidiAccess`, `createVirtualMd7`,
    `findMd7Inputs`, the parser and `md7MonitorReducer`.
  - **Patches (WP5):** `src/lib/patches/` — `FACTORY_PATCHES`, `searchPatches`,
    `discClicksFromZero`; `src/lib/params/` for the firmware-gated parameters.
  - **Workspace (WP6):** `src/lib/workspace/` — `OpfsIdbSampleLibrary`, `MemorySampleLibrary`,
    `IdbPatchMetaStore`, `IdbCardSnapshotStore`, `WorkspaceError`.
  - **Test helpers:** `src/test/fixtures/` (cards, WAVs), `src/lib/card/adapters/test/fake-fs-handle.ts`
    (fake directory handles that can be told to throw) and `fake-indexeddb`.

## Build

1. **`src/lib/device/`:** `DeviceProvider` and `useDevice()`, which supply a card opener,
   `MidiAccess`, `SampleLibrary`, `PatchMetaStore`, `CardSnapshotStore` and an audio-context
   factory.
   - `createRealDevice()` uses the File System Access picker, `WebMidiAccess` and the IndexedDB
     plus OPFS workspace.
   - `createEmulatedDevice()` uses `VirtualMidiAccess` with one virtual MD-7, and a demo card in
     OPFS (`OpfsCardStore.openFolder('demo-card')`) seeded from `typicalCard()` the first time.
     Its "open card" returns the demo card instead of showing a picker.
   - Emulator mode is on with `?emulator=1`, and by default in `import.meta.env.DEV`. Load the
     emulated device with a dynamic `import()`, so the fixtures it uses end up in a separate chunk
     that a normal production visit never downloads. Playwright runs against the production
     preview build, so `?emulator=1` must work there too.
   - Expose the virtual MD-7 from the emulated device (for example `device.emulator?.md7`), so the
     UI can offer on-screen pads and tests can press keys.
2. **`src/hooks/`**, each returning `{ state, actions }`, with no JSX and no user-facing strings
   (errors and issues stay as codes):
   - `useCard`: open, close, rescan, load the manifest, probe WAVs lazily with range reads,
     validation issues, dirty state, save (through `saveManifest`), and a backup of the manifest
     before the first save.
   - `useSlots`: slot list rows, assign, replace, clear, trim, tune.
   - `useKit`: 13 pads, assign, clear.
   - `useImport`: a queue of files that are converted with `convertToMd7` and stored in the
     library, with progress and per-file errors.
   - `useMonitor`: input selection, auto-detect of the MD-7, and live state from
     `md7MonitorReducer`.
   - `usePatches`: search, bank filter, favourites and notes.
   - `useWorkspace`: storage usage, persistence request, and card snapshots.
   - `useAudition`: Web Audio playback of a slot or library sample, with trim and transpose.

   jsdom has no Web Audio or OPFS. Take the audio context from the device, and test with fakes.

## Done when

- Every hook has `renderHook` tests over the fake adapters, including the error paths: permission
  denied, the card removed mid-save, and quota exceeded.
- A test shows the emulated device opening its demo card, and a key press on the virtual MD-7
  reaching `useMonitor`.
- `npm run build` puts the emulated device and fixtures in a separate chunk (check `dist/`).
- `npm run check` passes. The work is committed, pushed, and has a PR to `main`.

## Don't

- Don't build components, add locale strings, or edit `src/App.tsx` or `src/main.tsx`: wiring the
  provider into the app is WP9's first step.
- Don't change `src/lib/` modules owned by other packages. Describe any interface change you need
  in the PR instead.
- Don't add dependencies.
