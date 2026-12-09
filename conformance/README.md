# Firmware conformance harness (WP7)

This folder compiles the MD-7 sound-engine firmware's own manifest and WAV code on your computer
and checks that the editor reads and writes SD cards the same way. It needs no hardware.

The firmware is [moriarty486/md7_sound_engine_amy](https://github.com/moriarty486/md7_sound_engine_amy),
pinned at `b40ebb4` (2026-12-09, after sound engine #4 and #5). `docs/reference/` still cites
`a169f97`; [`docs/upstream/firmware-progress.md`](../docs/upstream/firmware-progress.md) lists what
has changed since.

## Build and run

You need `git`, `make`, a C compiler (`cc`: Clang on macOS, GCC on Linux) and the repo's Node
setup.

```bash
conformance/fetch.sh
```

```bash
make -C conformance
```

```bash
npx vitest run conformance
```

`fetch.sh` makes a sparse, shallow checkout of only the files it needs into `conformance/vendor/`
(git-ignored). `make` builds `conformance/build/harness` (also git-ignored). Without the harness,
`conformance.test.ts` skips itself, so `npm run check` passes on machines that haven't built it.
The `Firmware conformance` workflow runs all three steps on pull requests that touch
`src/lib/card`, `src/lib/patches`, `src/lib/wav`, `src/test/fixtures` or this folder.

`patches.test.ts` needs only `fetch.sh`, not the harness. It reads the firmware's
`main/amy/patches.h` (GPL-3.0, so only ever at test time) and checks that its 128 DX7 strings equal
the `dx7ToAmy` output and the upstream `fm.py` fixture.

## What's compiled

| Code                                      | How                                                                              |
| ----------------------------------------- | -------------------------------------------------------------------------------- |
| `main/load_info.c` (restore and writer)   | Compiled unmodified                                                              |
| cJSON v1.7.19                             | Compiled unmodified: the version ESP-IDF v5.5.3 bundles, which the firmware uses |
| `wav_parse_stream` (`sd_card_bridge.cpp`) | Copied verbatim by `extract.sh`: the rest of the file needs the SD/VFS drivers   |
| `wave_parse_header` and helpers (AMY)     | Copied verbatim by `extract.sh`: the rest of `transfer.c` needs the AMY engine   |

At `b40ebb4` the extracted ranges are `main/sd_card_bridge.cpp:438-476`, `main/amy/transfer.h:26-29`
(`wave_info_t`) and `main/amy/transfer.c:705-828` (`read_u16_le`, `read_u32_le`, `read_exact`,
`skip_bytes`, `wave_parse_header`). `extract.sh` finds the functions by name, prints each range,
and writes it into the generated file's comments.

`stubs/` holds the only host replacements: ESP log macros (to stderr), the ESP error codes,
empty FreeRTOS headers (`load_info.c` includes them but takes no locks), the `sdmmc_card_t` type,
AMY's file-read hook, and `sdcard.h`, which is force-included into `load_info.c` to redirect
`fopen`, `rename` and `remove` on `/sdcard/...` to a folder.

## The harness CLI

Each command prints JSON on stdout. Firmware log lines go to stderr.

- `harness load-info <card-dir>` runs `load_info_restore()` with `<card-dir>` as `/sdcard` and
  prints the kit and slot records it ends up with, read back through the public getters.
- `harness write-info <card-dir>` restores, then runs the firmware's writer (`load_info_write_json`,
  reached through `load_info_set_kit` with the kit it already has) and prints the
  `load_info.json` it wrote. **It overwrites the manifest in `<card-dir>`.**
- `harness wav <file>` runs both WAV parsers and prints `{ probe, amy }`, each with `ok` and, when
  accepted, the rate, channels, data offset and size, and frames as the firmware computes them.

## What the suite checks

For every fixture card in `src/test/fixtures/cards.ts`, plus the edge-case manifests in
`edge-cases.ts`:

- the firmware's kit and slots equal `parseLoadInfo(...).info`;
- the firmware's rewritten manifest equals `serialiseLoadInfo(...)` byte for byte.

For the WAVs in `brokenCard()`, each file's verdict (`both`, `probe-only`, `amy-only` or `neither`)
must match `expected/wav.json`, every `wav.*` trigger must fail at least one parser, and every file
outside `bad/` must pass both. For the example and typical cards, each slot's format fields must
match what the slot probe measures from its file.

The same WAVs also go through WP3's `readWavInfo` and `md7Playable`: `ok` must match "both parsers
accept" and `probeAccepts` must match the slot probe.

### Known differences

`KNOWN_DIFFERENCES` in `conformance.test.ts` lists the edge-case cards where the firmware and
`parseLoadInfo` disagree. It is empty now: the four WP7 found (trailing text, duplicate keys,
`file` cut mid-character, empty `file`) are fixed, and their cards are asserted like the rest. Add an
entry when a new edge case shows a difference. Its tests use `it.fails`: they pass while the
difference stands and fail once it's fixed, which is the signal to delete the entry.

`STRICTER_THAN_FIRMWARE` lists the `brokenCard()` WAVs the pinned firmware plays but the editor
still refuses on purpose. A unit runs whatever firmware it was last flashed with, so the editor
keeps the released firmware's rule until it can tell which firmware a unit runs. The one entry is
`bad/EXTENSIBLE.wav`: AMY plays 16-bit PCM extensible files since sound engine #2, but earlier
firmware plays them silent, so `wav.extensible` stays an error and import still converts them.
The suite checks that the firmware plays each listed file. Delete the entry when the editor's rule
changes.

The edge cases avoid negative or out-of-range numbers on purpose. `load_info.c` casts JSON doubles
straight to `uint32_t`, `uint8_t` and `int16_t`, which is undefined behaviour in C for those
values, so the result would depend on the CPU running the harness rather than on the firmware. `validate`
flags them as `slot.value-out-of-range` instead.

## Bump the pinned firmware

1. Set `FIRMWARE_SHA` in `fetch.sh` to the new full commit SHA.
2. Check which ESP-IDF version the firmware builds with (`.vscode/settings.json`,
   `idf.currentSetup`) and set `CJSON_SHA` to that version's `components/json/cJSON` submodule
   commit:
   `gh api "repos/espressif/esp-idf/contents/components/json/cJSON?ref=v5.5.3" --jq .sha`.
3. Run `conformance/fetch.sh`, `make -C conformance clean all` and `npx vitest run conformance`.
4. A failure shows a rule that moved. Update `docs/reference/` and the editor (or
   `expected/wav.json`, after checking the change by hand), and update the line ranges above and
   the pinned commit at the top of this file.
