# WP3: WAV codec and conversion

You're building the WAV reading, writing and conversion for the MD-7 editor. The MD-7 only plays
16-bit PCM WAVs with format tag 1, mono or stereo. First read `AGENTS.md`,
`docs/plan/work-packages.md` ("Rules for every package"), `docs/plan/architecture.md` §2
(`WavInfo`), `docs/reference/06-board-c-storage-sd-nvs.md` §4 and `docs/v1-spec.md` §5.2.

## Build, in `src/lib/wav/` (you own this folder, except `types.ts`)

1. **`read.ts`:** `readWavInfo(bytes: Uint8Array): WavInfo | null`.
   - Walk RIFF chunks with word alignment.
   - Report the format tag (resolving the real tag inside `WAVE_FORMAT_EXTENSIBLE`, while keeping
     the fact that the header is extensible), bits, channels, rate, frames, data offset and size,
     and whether `fmt ` comes before `data`.
   - It must work from just the first 64 KB of a file, since adapters read ranges, and say when
     more bytes are needed.
2. **`md7-compat.ts`:** `md7Playable(info)` returns `{ ok, reasons: IssueCode[] }`, mirroring both
   device parsers: `wav_parse_stream` (16-bit, channels ≥ 1, non-empty data) and AMY
   `wave_parse_header` (tag 1, 16-bit, 1–2 channels, rate > 0, fmt before data). It must flag
   files that pass the first parser but fail the second, such as extensible headers.
3. **`write.ts`:** `encodeMd7Wav(channels: Float32Array[], sampleRate): Uint8Array`. Canonical
   44-byte header, tag 1, 16-bit LE, TPDF dither, clipping. `isCanonicalMd7Wav(bytes)` reports
   when a file can be copied byte for byte.
4. **`convert.ts`:** `convertToMd7(input: ArrayBuffer, options)` decodes with `AudioContext`,
   resamples to 48 000 Hz with `OfflineAudioContext` (or keeps 44 100 Hz if asked), and has
   options to mix to mono, peak-normalise and trim leading and trailing silence. Keep the
   browser-dependent part thin and test the maths (dither, normalise, silence detection) as pure
   functions.
5. **`peaks.ts`:** `computePeaks(bytes, info, buckets)` returns min/max per bucket, for waveform
   views and trim editing.

Use the fixture writer in `src/test/fixtures/wav.ts` for every variant (8, 16, 24 and 32-bit
float, extensible, `fmt` after `data`, odd-sized chunks, stereo, zero-length data).

## Done when

- Every fixture variant has a `readWavInfo` and `md7Playable` test.
- Encoded files round-trip through `readWavInfo` and pass `md7Playable`.
- `npm run check` passes. The work is committed, pushed, and has a PR to `main`.

## Don't

- Don't use UI, i18n strings or storage. Don't add dependencies or edit other packages' folders.
