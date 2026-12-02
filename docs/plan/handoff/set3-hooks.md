# SET3: Sets hooks

Start this only after SET1 and SET2 are merged into `main`.

You're moving the MD-7 editor's editing state from the open card to the active Set. After this
package, the Samples and Kit screens edit a Set, and the card is only something to apply to or
import from.

## Read first

- `AGENTS.md`, `docs/plan/work-packages.md` ("Rules for every package").
- `docs/plan/sets-build.md`, all of it, and `docs/plan/sets.md`.
- `src/hooks/use-card.ts`, `use-slots.ts`, `use-kit.ts`, `use-workspace.ts` and their tests;
  `src/lib/device/`.
- `src/lib/sets/` (SET0 and SET2) and `src/lib/workspace/set-store.ts` (SET1).

## Build

1. **`src/lib/device/`:** the real device uses `IdbSetStore`; the emulator keeps `MemorySetStore`
   and seeds it with one Set imported from its demo card.
2. **`useSets`:** list, create, duplicate, rename, delete, export (download the zip) and the active
   Set id, remembered in `localStorage` (wrapped in try/catch). Requests persistent storage when the
   first Set is created. Exposes `usedBy` for a sample.
3. **`useSet`:** the active Set as `{ state, actions }`: `info`, `files`, issues from `validate()`,
   `edit` (a `model.ts` change), `bindSample(path, sampleId)`, `versions` and `restore(version)`.
   Edits save automatically, debounced; flush on Set switch and on `pagehide`.
4. **`useSlots` and `useKit`:** take the Set controller instead of the card controller. Rows read
   WAV info from the Library, not from card headers. `assignSample` picks a card path with
   `cardFileName` and binds it instead of writing to a card.
5. **`useCard`:** keeps open, close, rescan and the session backup. Drop `edit`, `restore` and
   `save` from it. Add `plan(set)` (runs `planApply`), `apply(plan, options)` (backup zip first,
   then `applyPlan`, then record `set.applied` and save any filled-in hashes) and
   `importAsSet()`. On open, make a Set active if its `applied.manifestHash` matches the card.
6. **`useWorkspace`:** unchanged, apart from what the new device field needs.

## Done when

- Tests cover: autosave and flush on switch; switching Sets changes what `useSlots` and `useKit`
  return; undo restores a version; plan then apply then plan again gives no writes; opening a card
  that matches a Set selects it; a failed apply leaves `set.applied` unchanged.
- The existing hook tests are updated, not deleted, wherever behaviour moved.
- `npm run check` passes. The work is committed, pushed, and has a PR to `main`. Say in the PR which
  components break against the new hook shapes; SET4 fixes them.

## Don't

- Don't edit components beyond what's needed to keep `npm run check` passing. If a screen must
  change shape, leave a minimal adapter and note it for SET4.
- No user-facing strings in hooks.
