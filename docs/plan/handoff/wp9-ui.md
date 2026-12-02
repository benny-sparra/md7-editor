# WP9: First-pass UI

Start this only after WP8 is merged into `main`.

You're building the first-pass screens of the MD-7 editor on top of the headless hooks. The aim is
simple, functional screens with a look borrowed from the Mach Devices marketing site, not the final
design. First read `AGENTS.md`, `docs/plan/README.md` §2 and §5 (browser policy and look),
`docs/v1-spec.md` (all of it) and the hooks in `src/hooks/`.

## Build, in `src/components/`, `src/App.tsx`, `src/i18n/locales/` and `e2e/`

1. **App shell:**
   - navigation between Card, Samples, Kit, Patches and Monitor
   - an unsupported-browser notice (Chromium-first, from `cardSupport()`)
   - an emulator-mode badge and the virtual 13-key panel when emulated
2. **Screens:**
   - **Card:** open, validation summary grouped by severity, save, backup.
   - **Samples:** the slot table, import drop zone with a progress queue, and a library panel.
   - **Trim and tune:** waveform view from `computePeaks`, draggable markers, audition.
   - **Kit:** a 13-pad layout matching the MD-7 key bed (five accidentals above C–B plus C5).
   - **Patches:** search, bank filter, favourites, notes.
   - **Monitor:** port picker, live key bed, log.
   - **Sound / Effects / Settings:** disabled controls built from `src/lib/params`, each with a
     "Needs firmware update" note linking to
     https://github.com/moriarty486/md7_sound_engine_amy/issues/1.
3. **Look:** use the theme tokens from plan README §5 (black background, Zilla Slab, `#121212`
   surfaces, mint button text, teal accent, square corners). Use Lucide icons and `cn(...)`. Don't
   use Mach Devices' logo, wordmark or product photos.
4. **Strings:** every string goes through `t()`, with complete `en-GB` resources, including
   messages for every validation `IssueCode` and parameter label key.
5. **Accessibility:** keyboard operation for pads and trim markers, visible focus, and accessible
   names and descriptions for disabled controls explaining why they're disabled.
6. **e2e journeys (Chromium):**
   - open a seeded OPFS card, import a WAV, assign it to a slot and key, save, and check the
     manifest;
   - fix a broken card;
   - monitor with the virtual MD-7.

   Plus one Firefox `@smoke` test that the app loads and shows the unsupported notice.

## Done when

- Spec acceptance criteria 1–5 and 7–10 hold. Criterion 6 is deferred, as the plan README §2
  explains.
- `npm run check` and `npm run test:e2e` pass. The work is committed, pushed, and has a PR to
  `main` with screenshots.

## Don't

- Don't change `src/lib/` or `src/hooks/` beyond what's needed to wire things up. Raise interface
  gaps in the PR.
