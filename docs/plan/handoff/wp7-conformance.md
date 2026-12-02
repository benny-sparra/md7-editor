# WP7: Firmware conformance harness

You're building a harness that runs the MD-7's own firmware code on a computer, to prove the
device reads the editor's SD card output the way the editor expects.

## Read first

- `AGENTS.md`, `docs/plan/work-packages.md` ("Rules for every package"), `docs/plan/testing.md` §4
  and `docs/reference/06-board-c-storage-sd-nvs.md` §4 and §6 ("ref 06").
- What's already on `main`:
  - `src/test/fixtures/cards.ts` (WP0): fixture cards as `[path, data][]` lists, including
    `brokenCard()` with its `triggers` map from issue code to path or slot.
  - `src/lib/card/parse.ts` and `serialise.ts` (WP1): `parseLoadInfo`, which is meant to be tolerant
    in exactly the way the firmware is, and `serialiseLoadInfo`.
  - WAV parsing (`readWavInfo`, `md7Playable`) is WP3, being built at the same time. It isn't on
    `main` yet.

The firmware is at https://github.com/moriarty486/md7_sound_engine_amy. Pin commit `a169f97`,
which the reference docs cite.

## Build, in `conformance/` (you own it) plus `.github/workflows/conformance.yml`

1. **`conformance/fetch.sh`:** fetches the pinned firmware commit (sparse checkout of
   `main/load_info.c`, `main/load_info.h`, the cJSON it uses, `main/sd_card_bridge.cpp` and
   `main/amy/transfer.c`, with their headers) into a git-ignored folder. Add the ignore rule in
   `conformance/.gitignore`.
2. **`conformance/stubs/`:** the smallest host stubs needed: ESP log macros, FreeRTOS mutex no-ops,
   and file I/O redirected to a folder.
   - If `wav_parse_stream` can't be built on its own, extract it with a script that copies the
     function verbatim, noting the line range.
   - Do the same for AMY's `wave_parse_header`.
3. **`conformance/harness.c`** plus a `Makefile`, built with the system C compiler.
   - `harness load-info <card-dir>` runs the firmware's restore path and prints the kit and slots
     it ends up with, as JSON.
   - `harness wav <file>` prints what each firmware parser accepts.
   - `harness write-info <card-dir>` runs the firmware's own manifest writer on what it loaded, so
     the output can be compared byte for byte with `serialiseLoadInfo`.
4. **`conformance/conformance.test.ts`:** a Vitest suite. Vitest runs every `*.test.ts` outside
   `e2e/`, so this runs in `npm run check` too: skip the whole suite with `describe.skipIf` when the
   harness binary hasn't been built. For each fixture card it:
   - writes the files to a temp folder and runs the harness over it;
   - compares the firmware's kit and slots with `parseLoadInfo`;
   - compares `write-info` output with `serialiseLoadInfo`;
   - compares `harness wav` results with the `wav.*` triggers in `brokenCard()`, from committed
     expected JSON. Wiring this to WP3's `md7Playable` is a follow-up once WP3 has merged; note it
     in your PR.
5. **The workflow:** a separate CI job that runs `conformance/fetch.sh`, `make -C conformance` and
   `npx vitest run conformance`, on pull requests touching `src/lib/card`, `src/lib/wav`,
   `src/test/fixtures` or `conformance`.

## Done when

- `conformance/fetch.sh && make -C conformance && npx vitest run conformance` passes locally on
  macOS, and the workflow passes on Ubuntu.
- `npm run check` still passes without the harness built.
- A README in `conformance/` explains how to build, run, and bump the pinned commit.
- Any difference the harness finds between the firmware and WP1 is reported in the PR description
  with the fixture that shows it. Don't change `src/` to fix it.
- The work is committed, pushed, and has a PR to `main`.
- If building the real C needs too many stubs, stop and write up the blockers in the PR
  description rather than porting the code to TypeScript.

## Don't

- Don't vendor the firmware into the repo beyond the stubs and the extracted functions.
- Don't edit `src/`, `package.json` or other workflows, and don't add npm dependencies.
