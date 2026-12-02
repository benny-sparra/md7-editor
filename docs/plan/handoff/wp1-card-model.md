# WP1: Card model and validation

You're building the `load_info.json` model and the card validation rules for the MD-7 editor, a
React/TypeScript app. Nothing here touches the DOM, files or the network: it's pure functions over
the shared types WP0 created.

## Read first

- `AGENTS.md`, `docs/plan/work-packages.md` ("Rules for every package") and
  `docs/plan/architecture.md` §2 and §5.
- The firmware facts in `docs/reference/06-board-c-storage-sd-nvs.md` §3–6 ("ref 06") and the
  rules table in `docs/v1-spec.md` §4.2.
- What WP0 gives you:
  - `src/lib/card/types.ts`: `LoadInfo`, `SlotRecord`, `SlotPitch`, the slot and kit constants,
    `LIMITS`, `Issue` and the `IssueCode` union.
  - `src/lib/card/card-store.ts`: `CardEntry` (`{ path, kind, size? }`) and the path helpers
    `normaliseCardPath`, `parentPath`, `baseName`.
  - `src/lib/wav/types.ts`: `WavInfo`. `formatTag` is the effective format (the sub-format for an
    extensible header) and `extensible` says whether the header was extensible.
  - `src/test/fixtures/`: `cards.ts` (`emptyCard`, `firmwareExampleCard`, `typicalCard`,
    `brokenCard`, `oversizedManifestCard`, `firmwareManifest`), `cjson.ts` (`cjsonPrint`, which
    reproduces the firmware's cJSON output) and `wav.ts` (`makeWav`, `md7Wav`).
  - `src/lib/card/memory-card-store.ts`: `MemoryCardStore`, to turn a fixture's files into
    `CardEntry[]` with `walk()`.

## Build, in `src/lib/card/`

You own this folder except the WP0 files (`types.ts`, `card-store.ts`, `memory-card-store.ts`)
and `adapters/` (WP2).

1. **`parse.ts`:** `parseLoadInfo(text: string): { info: LoadInfo; issues: Issue[] }`. Be tolerant
   in exactly the way the firmware is (ref 06 §6), and emit an `Issue` for every tolerance:
   - missing optional fields default to 0, and pitch defaults to original / 60 / 0
     (`manifest.field-defaulted`)
   - non-numeric `kit` entries are skipped without using up a key position
     (`kit.invalid-entry`), and a kit that isn't 13 long is padded or cut (`kit.wrong-length`)
   - kit values outside 258–359 become 65535
   - out-of-range slots are skipped (`slot.out-of-range`)
   - for duplicate slots the last one wins (`slot.duplicate`)
   - `pitch.mode` other than `"key-track"` becomes `"original"` (`slot.pitch-mode-unknown`)
   - `file` is cut to `LIMITS.fileFieldMaxChars` (`slot.file-truncated`)

   Invalid JSON returns an empty manifest and `manifest.invalid-json`. Text over
   `LIMITS.manifestMaxBytes` (measured in UTF-8 bytes) returns an empty manifest and
   `manifest.too-large`, because the device ignores it and boots with no slots.

2. **`serialise.ts`:** `serialiseLoadInfo(info): string`, byte-compatible with the firmware's
   `cJSON_Print` output: tabs, `"key":<TAB>value`, arrays inline as `[a, b]`, no trailing newline.
   Keys in the firmware's order (version, trim_unit, kit, slots; each slot: slot, file, start, end,
   sample_rate_hz, channels, frames, duration_ms, pitch {mode, base_note, fine_cents}). Slots are
   sorted by number. `version` is always 3 and `trim_unit` always `"frames"`.
   Write it in `src/lib`; don't import from `src/test/`. Test it against `cjsonPrint` and
   `firmwareManifest`.

3. **`model.ts`:** pure, immutable edit operations:
   - `assignSlot(info, slot, file, wavInfo)`: a new file resets trim and pitch; the same file
     keeps them
   - `clearSlot`, which also clears kit keys that point at the slot
   - `setTrim`, `setTune` (semitones ±`LIMITS.tuneSemitones`, cents ±`LIMITS.tuneCents`),
     `setKitKey`, `clearKitKey`
   - `firstFreeSlot`

   Each recomputes `duration_ms = floor(frames × 1000 / rate)`. Out-of-range input throws a
   `RangeError`; it isn't a card issue.

4. **`validate.ts`:**
   `validate(info, entries, wav, manifestBytes?): Issue[]`
   - `entries` is `CardEntry[]` for the whole card.
   - `wav` is `Map<string, WavInfo | null>`, keyed by card path. `null` means the file couldn't be
     parsed (`wav.unreadable`). WAV parsing is WP3's job, so build `WavInfo` values by hand in your
     tests.
   - It is synchronous and does no I/O.

   Implement every row of spec §4.2, plus:
   - the stale `load_info.json.tmp` rule (`manifest.tmp-present`)
   - the `MIC_TAKE_*` rule (`mic-take.may-be-corrupt`)
   - the device's listing rules (ref 06 §3): dot-files are hidden, and only folders, `.wav` and
     `.sf2` files are visible. `MemoryCardStore` lists everything on purpose, so this filtering
     lives here. Export it as `visibleEntries(entries)` so the hooks can use the same rule.

   If you need an `IssueCode` that isn't in WP0's union, adding it to the union in `types.ts` is
   the one edit you may make there. List each addition in your PR description.

## Done when

- Each rule has a passing case and a failing case, built from the fixtures.
- For every entry in `brokenCard().triggers`, a test checks that `validate` reports that code at
  that path or slot. If you think a trigger is wrong, fix the fixture and say so in the PR.
- `serialiseLoadInfo(parseLoadInfo(x).info)` returns `x` exactly for `firmwareExampleCard()` and
  `typicalCard()`.
- `npm run check` passes. The work is committed on your branch, pushed, and has a PR to `main`.

## Don't

- Don't read files or touch the DOM. Adapters and hooks belong to other packages.
- Don't write user-facing strings. Return `Issue` codes, with values in `data`.
- Don't add dependencies or edit other packages' folders.
