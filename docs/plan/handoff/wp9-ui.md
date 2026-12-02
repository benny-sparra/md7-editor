# WP9: First-pass UI

Start this only after WP8 is merged into `main`.

You're building the first-pass screens of the MD-7 editor on top of the headless hooks. The aim is
simple, functional screens with a look borrowed from the Mach Devices marketing site, not the final
design. All the logic exists already: this package is markup, strings, wiring and browser tests.

## Read first

- `AGENTS.md`, `docs/plan/README.md` §2 and §5 (browser policy and look) and `docs/v1-spec.md` (all
  of it, especially §11, the acceptance criteria).
- `src/lib/device/`: `loadDevice()` (picks the emulated or real device from `?emulator=1|0`, on by
  default under the dev server), `DeviceProvider`, `useDevice()` and the `Device` type, including
  `device.cardSupport` and `device.emulator?.md7`.
- `src/hooks/`: `useCard`, `useSlots`, `useKit`, `useImport`, `useMonitor`, `usePatches`,
  `useWorkspace`, `useAudition`. Each returns `{ state, actions }` and reports errors and issues as
  codes.
- `src/lib/`: `IssueCode` and `Issue` in `card/types.ts`; `computePeaks` in `wav/peaks.ts`;
  `PATCH_BANK_LABEL_KEYS` in `patches/`; the parameter definitions and label keys in `params/`;
  `CardStoreError`, `MidiAccessError`, `WorkspaceError` and `DeviceErrorCode` codes.
- `src/index.css`: the theme tokens (`background`, `foreground`, `heading`, `muted-foreground`,
  `surface`, `surface-foreground`, `accent`, `border`; Zilla Slab; square corners).
- `e2e/support/card.ts`: `seedCard(page, fixture)` puts a fixture card behind
  `showDirectoryPicker`; `src/test/fixtures/cards.ts` has the cards.

## Build, in `src/components/`, `src/App.tsx`, `src/main.tsx`, `src/i18n/locales/` and `e2e/`

1. **Wiring:** in `main.tsx`, await `loadDevice()` and wrap `<App />` in `<DeviceProvider>`. Check
   that `npm run build` now puts the emulated device and fixtures in their own chunk.
2. **App shell:**
   - navigation between Card, Samples, Kit, Patches, Monitor, and Sound / Effects / Settings
   - an unsupported-browser notice when `device.cardSupport.picker` is false (Chromium first)
   - an emulator-mode badge, and the virtual 13-key panel driving `device.emulator.md7`
3. **Screens:**
   - **Card:** open, validation summary grouped by severity, save, backup.
   - **Samples:** the slot table, an import drop zone with a progress queue, and a library panel.
   - **Trim and tune:** waveform view from `computePeaks`, draggable markers, audition.
   - **Kit:** a 13-pad layout matching the MD-7 key bed (five accidentals above C–B, plus C5).
   - **Patches:** search, bank filter, favourites, notes.
   - **Monitor:** port picker, live key bed, log.
   - **Sound / Effects / Settings:** disabled controls built from `src/lib/params`, each with a
     "Needs firmware update" note linking to
     https://github.com/moriarty486/md7_sound_engine_amy/issues/1.
4. **Look:** use the theme tokens, Lucide icons and `cn(...)`; one utility per property. Don't use
   rounded utilities, or Mach Devices' logo, wordmark or product photos.
5. **Strings:** every string goes through `t()`, with complete `en-GB` resources, including a
   message for every `IssueCode` (using its `data` values), every error code, and every patch bank
   and parameter label key. Add a unit test that fails when an `IssueCode` has no message.
6. **Accessibility:** keyboard operation for pads and trim markers, visible focus, and accessible
   names and descriptions for disabled controls explaining why they're disabled.
7. **e2e journeys (Chromium):** use `?emulator=0` with `seedCard` for card journeys, so the real
   File System Access path runs against OPFS, and `?emulator=1` for the monitor.
   - open a seeded `typicalCard()`, import a WAV, assign it to a slot and key, save, and check the
     manifest written to OPFS;
   - open `brokenCard()`, see the issues, fix some, and save;
   - monitor with the virtual MD-7: press keys on the panel and see them on the key bed and log.

   Keep the existing Firefox `@smoke` test passing, and extend it to check the unsupported notice.

## Done when

- Spec acceptance criteria 1–5 and 7–10 hold. Criterion 6 is deferred, as plan README §2
  explains.
- `npm run check` and `npm run test:e2e` pass.
- The work is committed, pushed, and has a PR to `main` that describes each screen and how to try
  it (`npm run dev` opens in emulator mode).

## Don't

- Don't change `src/lib/` or `src/hooks/`. If a hook is missing something the UI needs, raise it in
  the PR rather than working around it in components.
- Don't add dependencies.
