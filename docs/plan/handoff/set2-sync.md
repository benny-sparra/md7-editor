# SET2: Sync and import

Start this only after SET0 is merged into `main`. It runs in parallel with SET1.

You're writing the pure logic that compares a Set with a card folder, applies it with as few writes
as possible, and turns a card into a new Set.

## Read first

- `AGENTS.md`, `docs/plan/work-packages.md` ("Rules for every package").
- `docs/plan/sets.md` §3–4 and `docs/plan/sets-build.md` §2 and §4.
- `src/lib/sets/types.ts`, `src/lib/card/` (`validate`, `parse`, `serialise`, `backup-zip.ts`,
  `adapters/save-manifest.ts`), `src/lib/workspace/types.ts`, `src/test/fixtures/sets.ts`.
- Ref 06 §6 and §8 for the manifest and the atomic save.

## Build, in `src/lib/sets/` (you own it, except `types.ts` and `memory-set-store.ts`)

1. **`plan-apply.ts`:** `planApply` returning an `ApplyPlan` as in `sets-build.md` §4.
   - Match paths case-insensitively, as FAT does.
   - Compare sizes first; hash only files whose size matches. Take a `hashFile` function so tests
     can count reads.
   - Fill a missing `md7.sha256` from the Library bytes and report it, so the caller can save it.
   - `removable` lists files the card's current manifest uses and the Set doesn't, never
     `MIC_TAKE_NN.WAV` and never files no manifest used.
   - `drift` compares the card's manifest hash with `set.applied`.
   - `issues` is `validate()` of the Set against the card's entries as they will be afterwards.
2. **`apply.ts`:** `applyPlan` writes WAVs, then the manifest through `saveManifest`, then removals
   if asked. It reports progress in bytes and stops on the first failure, with an error code and
   the path.
3. **`import-card.ts`:** `importCard` adds each WAV the manifest uses to the Library (card bytes as
   both original and card copy) and returns a new `SetRecord` with `origin: { kind: 'card' }`.
   Missing or unreadable files become issues, not failures.
4. **`export-zip.ts`:** `exportSetZip` builds a zip of the manifest and its WAVs from the Library,
   laid out like a card.

## Done when

- `planApply` has a test for each row of the `sets.md` §4 table, plus drift, size-match with a hash
  mismatch, case-insensitive paths and mic takes.
- Import followed by `planApply` on the same card plans no writes.
- A failed WAV write leaves the old manifest on the card.
- `npm run check` passes. The work is committed, pushed, and has a PR to `main`.

## Don't

- No React, no UI, no user-facing sentences: return codes.
- Don't edit the shared types. If one needs to change, stop and describe the change in the PR.
