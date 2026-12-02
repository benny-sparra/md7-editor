# WP7: Firmware conformance harness

You're building a harness that runs the MD-7's own firmware code on a computer, to prove the
editor's SD card output is read by the device the way the editor expects. First read `AGENTS.md`,
`docs/plan/work-packages.md` ("Rules for every package"), `docs/plan/testing.md` §4 and
`docs/reference/06-board-c-storage-sd-nvs.md` §4 and §6.

The firmware is at https://github.com/moriarty486/md7_sound_engine_amy. Pin commit `a169f97`,
which the reference docs cite.

## Build, in `conformance/` (you own it) plus `.github/workflows/conformance.yml`

1. **`conformance/fetch.sh`:** fetches the pinned firmware commit (sparse checkout of
   `main/load_info.c`, `main/load_info.h`, the cJSON it uses, `main/sd_card_bridge.cpp` and
   `main/amy/transfer.c` with their headers) into an ignored folder.
2. **`conformance/stubs/`:** the smallest host stubs needed: ESP log macros, FreeRTOS mutex no-ops,
   and file I/O redirected to a folder.
   - If `wav_parse_stream` can't be built on its own, extract it with a script that copies the
     function verbatim, noting the line range.
   - Do the same for AMY's `wave_parse_header`.
3. **`conformance/harness.c`** plus a `Makefile` or CMake, built with the system C compiler.
   - `harness load-info <card-dir>` runs the firmware's restore path and prints the kit and slots
     it ends up with, as JSON.
   - `harness wav <file>` prints what each firmware parser accepts.
4. **`conformance/run.ts`:** run with `node --experimental-strip-types` or `tsx` only if already
   installed (no new dependencies). It does three things:
   - writes every fixture card from `src/test/fixtures/cards.ts` to a temp folder;
   - runs the harness over each one;
   - compares the results with the editor's own `parseLoadInfo` and `md7Playable`, from WP1 and
     WP3.

   Until those packages have landed, it compares against expected JSON files committed beside it.

5. **The workflow:** a separate CI job that runs on pull requests touching `src/lib/card`,
   `src/lib/wav`, `src/test/fixtures` or `conformance`.

## Done when

- `make -C conformance && node conformance/run.ts` passes locally on macOS and in CI on Ubuntu.
- A README in `conformance/` explains how to bump the pinned commit.
- The work is committed, pushed, and has a PR to `main`.
- If building the real C turns out to need too many stubs, stop and write up the blockers in the PR
  description rather than porting the code to TypeScript.

## Don't

- Don't vendor the firmware into the repo beyond the stubs.
- Don't edit `src/` or add npm dependencies.
