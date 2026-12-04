# SET4: Sets UI

> Built in PR #41, which put Sets on Home rather than a Sets screen and a Card screen. See the
> decisions in `docs/plan/sets-build.md` §2 for what was built; this prompt is kept as written.

Start this only after SET3 is merged into `main`.

You're building the screens for Sets in the MD-7 editor on top of the SET3 hooks.

## Read first

- `AGENTS.md` (especially Accessibility), `ACCESSIBILITY.md`, `docs/plan/work-packages.md`
  ("Rules for every package").
- `docs/plan/sets-build.md` §2 (the UI decisions) and `docs/plan/sets.md` §3–4.
- `src/components/shell/`, `src/components/card/card-screen.tsx`, `src/components/samples/`,
  `src/components/kit/`, and the SET3 PR's notes on what broke.

## Build

1. **Header:** the active Set's name with a switcher (native `popover` with a listbox, arrow keys,
   `Home`, `End`, Escape). An unsaved-to-card marker when the Set differs from its last apply.
2. **Sets screen** in the nav: a list with name, sample count, last updated and last applied card;
   create, duplicate, rename, delete (a `<dialog>` that says audio is kept) and export. A version
   list for undo.
3. **Card screen:** open a card folder; compare it with the active Set ("Up to date" or the plan
   summary); "Apply to card" opens a dialog with the plan (files to write, total size, the
   "Remove files no longer used" checkbox with the list, drift warning, validation issues), then
   progress as `role="status"`. "Import as new Set" for a card no Set matches. Unused mic takes with
   "Add to Library".
4. **Samples library:** "Used in N Sets" on each sample, and a confirmed "Remove unused samples"
   action.
5. Every string through `t()` in `en-GB.ts`. Remove the old card Save button and its strings.

## Done when

- Rendered tests of names and keyboard routes for the switcher, Sets list and apply dialog.
- New axe states in `src/test/accessibility.a11y.test.tsx` for the Sets screen, the open switcher
  and the apply dialog. Any token on a new surface has its pairing in `colour-contrast.test.ts`.
- Playwright journeys (Chromium): create a Set, add a sample, apply to a seeded card, reopen and see
  "Up to date"; import a card as a Set; switch Sets and see the transfer size change.
- `ACCESSIBILITY.md` describes the Sets screen and the apply dialog.
- `npm run check` and `npm run test:e2e` pass. The work is committed, pushed, and has a PR to
  `main`.

## Don't

- Don't change hooks or `src/lib/`. If a hook is missing something, stop and describe it in the PR.
- Don't build On device or anything that needs USB transfer.
