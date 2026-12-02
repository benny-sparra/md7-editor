# Work packages

Each package is sized for one session and owns the folders listed in `architecture.md` §5. A
package is done when its own tests pass, `npm run check` passes, and it has a pull request against
`main`.

## Order and dependencies

```
WP0 Foundations (this session, merged first)
 ├─ WP1 Card model & validation ─────┐
 ├─ WP2 Card I/O adapters ───────────┤
 ├─ WP3 WAV codec ───────────────────┤
 ├─ WP4 MIDI + virtual MD-7 ─────────┼─► WP8 Headless hooks ─► WP9 First-pass UI
 ├─ WP5 Patch & param data ──────────┤
 ├─ WP6 Workspace store ─────────────┘
 └─ WP7 Firmware conformance harness (independent; feeds WP1 fixes)
```

WP1–WP7 run in parallel, each in its own worktree and branch cut from `main` after WP0 is merged.
None of them depends on another's code: they share only the WP0 types and interfaces.

| WP  | Name                               | Owns                                                | Depends on     | Size | Prompt                                                         |
| --- | ---------------------------------- | --------------------------------------------------- | -------------- | ---- | -------------------------------------------------------------- |
| 0   | Foundations                        | shared types, interfaces, `src/test/`, deps, config | —              | M    | done here                                                      |
| 1   | Card model and validation          | `src/lib/card/` (not adapters)                      | WP0            | M    | [handoff/wp1-card-model.md](handoff/wp1-card-model.md)         |
| 2   | Card I/O adapters                  | `src/lib/card/adapters/`                            | WP0            | S    | [handoff/wp2-card-adapters.md](handoff/wp2-card-adapters.md)   |
| 3   | WAV codec and conversion           | `src/lib/wav/`                                      | WP0            | M    | [handoff/wp3-wav.md](handoff/wp3-wav.md)                       |
| 4   | MIDI parsing and virtual MD-7      | `src/lib/midi/`                                     | WP0            | S    | [handoff/wp4-midi.md](handoff/wp4-midi.md)                     |
| 5   | Patch and parameter data           | `src/lib/patches/`, `src/lib/params/`               | WP0            | S    | [handoff/wp5-patches-params.md](handoff/wp5-patches-params.md) |
| 6   | Workspace store                    | `src/lib/workspace/` implementations                | WP0            | M    | [handoff/wp6-workspace.md](handoff/wp6-workspace.md)           |
| 7   | Firmware conformance harness       | `conformance/`, `.github/workflows/conformance.yml` | WP0            | M    | [handoff/wp7-conformance.md](handoff/wp7-conformance.md)       |
| 8   | Headless hooks and device provider | `src/hooks/`, `src/lib/device/`                     | WP1–WP6 merged | M    | [handoff/wp8-hooks.md](handoff/wp8-hooks.md)                   |
| 9   | First-pass UI                      | `src/components/`, `src/App.tsx`, locales, `e2e/`   | WP8 merged     | L    | [handoff/wp9-ui.md](handoff/wp9-ui.md)                         |

## WP0: Foundations (this session)

1. **Shared types and interfaces** exactly as `architecture.md` §2–4 describe, with doc comments
   citing the reference docs: `src/lib/card/types.ts`, `src/lib/card/card-store.ts`,
   `src/lib/wav/types.ts`, `src/lib/midi/midi-access.ts` (which also holds the `VirtualMd7`
   interface) and `src/lib/workspace/types.ts`, plus the `IssueCode` union. Interfaces live apart
   from the files WP4 and WP6 implement, so no two packages edit the same file.
2. **`MemoryCardStore`** (needed by everyone's tests): a plain in-memory filesystem in insertion
   order. Device listing rules belong to WP1 validation.
3. **Test fixtures:** `src/test/fixtures/wav.ts` (a writer for any WAV variant) and
   `src/test/fixtures/cards.ts` (`emptyCard`, `firmwareExampleCard`, `typicalCard`, `brokenCard`).
4. **Dependencies,** all added now: `idb`, `fflate` (zip, for backups and the later fallback),
   `fake-indexeddb` (dev). WP4's Node script uses the `midi` npm package only if it builds cleanly;
   otherwise WP4 documents the IAC route instead.
5. **Playwright:** Chromium runs everything, Firefox runs `@smoke` only (`grep` on the Firefox
   project). Add a helper that seeds OPFS with a fixture card and overrides `showDirectoryPicker`.
6. **`AGENTS.md`:** record the Chromium-first policy, the "codes not sentences" rule for
   `src/lib/`, the folder ownership table and the dependency rule.
7. **Theme tokens** from `README.md` §5 in `src/index.css`, so WP9 starts from them.

## Rules for every package

- Only edit the folders your package owns. To change a WP0 type or interface, stop and describe the
  change in the PR description instead of making it.
- No new dependencies. If one is needed, explain why in the final report.
- Library code returns codes and data, never user-facing sentences.
- Cite the reference doc section (for example `ref 06 §4`) in comments where code encodes a
  firmware rule.
- Tests sit beside the code (`*.test.ts`). Run `npm run check` before every commit.
- Commit on your own branch, push, and open a PR to `main`.
