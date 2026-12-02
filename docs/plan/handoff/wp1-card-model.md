# WP1: Card model and validation

You're building the `load_info.json` model and the card validation rules for the MD-7 editor, a
React/TypeScript app. First read `AGENTS.md`, `docs/plan/work-packages.md` ("Rules for every
package") and `docs/plan/architecture.md` §2. Then read the firmware facts in
`docs/reference/06-board-c-storage-sd-nvs.md` §3–6 and the rules table in `docs/v1-spec.md` §4.2.

## Build, in `src/lib/card/` (you own this folder, except `types.ts`, `card-store.ts` and `adapters/`)

1. **`parse.ts`:** `parseLoadInfo(text: string): { info: LoadInfo; issues: Issue[] }`. It must be
   tolerant in exactly the way the firmware is (ref 06 §6):
   - missing optional fields default to 0, and pitch defaults to original / 60 / 0
   - non-numeric `kit` entries are skipped without using up a key position
   - kit values outside 258–359 become 65535
   - out-of-range slots are skipped
   - for duplicate slots the last one wins
   - `pitch.mode` other than `"key-track"` becomes `"original"`
   - `file` is truncated to 120 characters

   Every tolerance also emits an `Issue`. Invalid JSON, or text over 65 536 bytes, returns an
   empty manifest and an error.

2. **`serialise.ts`:** `serialiseLoadInfo(info): string`. Byte-compatible with the firmware's
   `cJSON_Print` output: `version: 3`, `trim_unit: "frames"`, slots sorted by number, key order
   as in ref 06 §6. Check whether cJSON indents with tabs or spaces in
   `md7_sound_engine_amy/main/load_info.c` and the bundled cJSON source
   (https://github.com/moriarty486/md7_sound_engine_amy), and match it.
3. **`model.ts`:** pure, immutable edit operations:
   - `assignSlot(info, slot, file, wavInfo)` (a new file resets trim and pitch; the same file
     keeps them)
   - `clearSlot` (also clears kit keys that point at the slot)
   - `setTrim`, `setTune(semitones −24..24, cents −100..100)`, `setKitKey`, `clearKitKey`
   - `firstFreeSlot`

   Each recomputes `duration_ms = floor(frames × 1000 / rate)`.

4. **`validate.ts`:** `validate(info, entries, wav, manifestBytes?): Issue[]`, where `entries` is
   `CardEntry[]` and `wav` is `Map<string, WavInfo>`. It implements every row of spec §4.2, plus
   the stale `.tmp` and `MIC_TAKE_*` rules. It is synchronous and does no I/O. If an `IssueCode`
   you need is missing from WP0's union, add it to the union in `types.ts` as the one allowed edit
   there, and list it in your PR description.

## Done when

- Fixtures from `src/test/fixtures/cards.ts` cover each rule with a passing and a failing case.
- `serialiseLoadInfo(parseLoadInfo(x))` reproduces the firmware example in ref 06 §6 exactly.
- `npm run check` passes. The work is committed on your branch, pushed, and has a PR to `main`.

## Don't

- Don't read files or touch the DOM. Adapters and hooks are other packages.
- Don't write user-facing strings. Return `Issue` codes with data.
- Don't add dependencies or edit other packages' folders.
