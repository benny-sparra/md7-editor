# WP3: WAV codec and conversion

You're building the WAV reading, writing and conversion for the MD-7 editor. The MD-7 only plays
16-bit PCM WAVs with format tag 1, mono or stereo.

## Read first

- `AGENTS.md`, `docs/plan/work-packages.md` ("Rules for every package") and
  `docs/plan/architecture.md` §2 and §5.
- `docs/reference/06-board-c-storage-sd-nvs.md` §4 ("ref 06") and `docs/v1-spec.md` §5.2.
- What's already on `main`:
  - `src/lib/wav/types.ts` (WP0): `WAV_FORMAT` and `WavInfo`. `formatTag` is the effective format
    (the sub-format inside an extensible header), `extensible` says whether the header was
    extensible, and `fmtBeforeData` records chunk order.
  - `src/test/fixtures/wav.ts` (WP0): `makeWav(options)` writes any variant (8, 16, 24 and 32-bit,
    float, extensible, `fmt` after `data`, odd-sized chunks, stereo, empty data), and `md7Wav`
    writes the canonical form.
  - `src/lib/card/validate.ts` (WP1): `wavIssues` already turns a `WavInfo` into `wav.*` issue
    codes. Your `md7Playable` must agree with it.

## Build, in `src/lib/wav/` (you own this folder, except `types.ts`)

1. **`read.ts`:** `readWavInfo(bytes: Uint8Array): ReadWavResult`, where `ReadWavResult` is
   `{ status: 'ok'; info: WavInfo } | { status: 'need-more'; bytes: number } | { status: 'invalid' }`.
   - Walk RIFF chunks with word alignment (odd-sized chunks have a pad byte).
   - Work from the first part of a file only. Card adapters read a range (start with 64 KB), and
     `need-more` says how many bytes from the start are needed to reach the `data` chunk header.
   - Fill every `WavInfo` field, including `dataOffset`, `dataBytes`, `frames` and `fmtBeforeData`.
2. **`md7-compat.ts`:** `md7Playable(info)` returns `{ ok: boolean; reasons: IssueCode[] }`,
   mirroring both device parsers (ref 06 §4): `wav_parse_stream` (16-bit, channels ≥ 1, non-empty
   data) and AMY's `wave_parse_header` (tag 1, 16-bit, 1–2 channels, rate > 0, fmt before data).
   It must flag files that pass the first parser but fail the second, such as extensible headers.
   - Write a test that runs every `makeWav` variant through both `md7Playable` and WP1's
     validation and checks they report the same `wav.*` codes. Don't edit `validate.ts`; if WP1
     should call `md7Playable` instead of its own checks, say so in your PR as a follow-up.
3. **`write.ts`:** `encodeMd7Wav(channels: Float32Array[], sampleRate): Uint8Array`, with the
   canonical 44-byte header, tag 1, 16-bit little-endian, TPDF dither and clipping.
   `isCanonicalMd7Wav(bytes)` reports when a file can be copied to the card byte for byte.
4. **`convert.ts`:** `convertToMd7(input: ArrayBuffer, options)` decodes with `AudioContext`,
   resamples to 48 000 Hz with `OfflineAudioContext` (or keeps 44 100 Hz if asked), and has options
   to mix to mono, peak-normalise and trim leading and trailing silence.
   - jsdom has no Web Audio, so keep the browser part thin and test the maths (dither, normalise,
     silence detection, mixdown) as pure functions in `dsp.ts`.
5. **`peaks.ts`:** `computePeaks(bytes, info, buckets)` returns min and max per bucket, for
   waveform views and trim editing.

## Done when

- Every fixture variant has a `readWavInfo` test and an `md7Playable` test, and the agreement test
  with WP1's validation passes.
- `need-more` is tested by cutting a file before its `data` chunk header.
- Encoded files round-trip through `readWavInfo`, pass `md7Playable` and are canonical.
- `npm run check` passes. The work is committed, pushed, and has a PR to `main`.

## Don't

- Don't use UI, i18n strings or storage.
- Don't add dependencies or edit other packages' folders, including `src/lib/card/`.
