# WP5: Patch and parameter data

You're turning MD-7 reference material into typed data for the editor: the factory patch list and
the definitions of the sound parameters (which stay disabled until the firmware supports them).
Nothing from the other packages is needed: this is data plus a few pure functions.

First read `AGENTS.md` (Node 24 runs `.ts` scripts directly, with no build step),
`docs/plan/work-packages.md` ("Rules for every package"), `docs/v1-spec.md` §7 and §9, `docs/reference/05-board-a-modes-and-parameters.md` §2.4 and Appendix A, and
`docs/reference/04-board-c-sound-engine.md` §3.

## Build

1. **`src/lib/patches/factory.ts`:** all 258 factory patches as
   `{ index, name, bank: 'juno6' | 'dx7' | 'piano' | 'amyboard' }`.
   - Generate it with a script (`scripts/gen-patches.ts`) from Appendix A, or better from the
     firmware's `md7_display/main/core/patch_names.h`
     (https://github.com/moriarty486/md7_display), so it can be regenerated.
   - Commit both the script and its output.
   - Add `searchPatches(query)` and `discClicksFromZero(index)`. M0 moves one patch per click, so
     the clicks count is the patch index; document that assumption.
2. **`src/lib/params/`:** data-only definitions of the firmware-gated parameters in spec §9:
   - The 12 Free Play M1 roles (bend, mod, filter, resonance, env, key tracking, type, vibrato,
     attack, decay, sustain, release). Each has an id, label key (an i18n key, not text), raw
     range, default, the `CMD_SET_PARAM` id from ref 03, and a display formatter.
   - Formatters use the engine's scaling from ref 04 §3: cutoff `65 × 2^(v × 7.53 / 127)` Hz,
     Q `0.7 × 2^(v / 32)`, attack `v × 2000 / 127` ms, decay and release `v × 3000 / 127` ms.
     Filter type is LP12/LP24/BP/HP.
   - The effects parameters (`PARAM_FX_*`) and settings rows from ref 05, marked
     `available: false`.

## Done when

- A test checks there are 258 patches, that indices are contiguous, and that bank boundaries are
  0–127, 128–255, 256 and 257.
- Formatter tests check known values against ref 04.
- `npm run check` passes. The work is committed, pushed, and has a PR to `main`.

## Don't

- Don't edit locale files. List the label keys you used in the PR description so WP9 can add the
  strings.
- Don't build UI or add dependencies. Don't edit other packages' folders or `package.json`; run
  the generator with `node scripts/gen-patches.ts` and document that in its header.
