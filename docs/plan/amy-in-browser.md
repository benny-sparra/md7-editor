# AMY in the browser

Status: spike done 2026-12-09, slim build measured the same day (§3.1), and the build, headers and
notices landed the same day (§8, item 1 to 3), followed by the player and the Patches screen
(items 4 to 6). Item 12 of [unblocked-work.md](unblocked-work.md). No package was added.
**Recommendation, since adopted: AMY, built for this app from a pinned upstream commit (§7), not
upstream's prebuilt web files.**

## 1. Question

Can AMY, the MD-7's sound engine (ref 04), run in the browser well enough for the Patches screen to
play factory patches with no MD-7 attached, using the AMY strings that `junoToAmy` in
`src/lib/patches/juno-amy.ts` already builds?

Yes. Upstream's own web build loads in Chromium, accepts our strings as a user patch and plays them
at the right pitch. It needs two header changes (§4), and the prebuilt files are larger than they
need to be (§3).

## 2. The build that exists

Upstream AMY ([shorepine/amy](https://github.com/shorepine/amy)) ships a browser build in its
`docs/` folder, used by its own web demos and REPL:

| File                     | What                                                                                     |
| ------------------------ | ---------------------------------------------------------------------------------------- |
| `docs/amy.js`            | Emscripten glue, with `src/amy_connector.js` and the generated JS API appended           |
| `docs/amy.wasm`          | The engine, compiled with `emcc -O3`                                                     |
| `docs/enable-threads.js` | A service worker (an edited coi-serviceworker, MIT) that fakes COOP/COEP on GitHub Pages |

Version read: **1.2.222**, commit `9c739c7` (2026-12-06). Upstream rebuilds `docs/` with each
release (`make deploy-web`). The Makefile's `EMSCRIPTEN_OPTIONS` build an Emscripten Audio Worklet
(`-sAUDIO_WORKLET -sWASM_WORKERS`) through miniaudio, with shared memory, `MODULARIZE` as
`amyModule`, 128 MiB initial memory and growth allowed. It also links the Gamma9001 drum banks
(`-DGAMMA9001`).

There is no npm package. The `amy` name on npm is an unrelated placeholder (0.0.1).

## 3. Licence and size

**Licence.** AMY is MIT (Copyright 2022 Brian Whitman and Daniel PW Ellis), already in
`THIRD_PARTY_NOTICES.md` for the patch data. A shipped build would add notices for what is compiled
in with it: miniaudio (public domain or MIT-0) and the Emscripten runtime (MIT). Two parts of a
stock build are worth leaving out:

- **Gamma9001 drum banks.** Recordings of TR-808, TR-909, Linn 9000 and other machines. The repo
  states no source or licence for them beyond its own MIT file. The Patches screen doesn't need
  them.
- **The built-in patch table** (`src/patches.h`). Patches 128–255 are AMY strings of DX7 voices,
  and many match Yamaha's ROM voices, which this repo already keeps out of its own banks
  (`THIRD_PARTY_NOTICES.md`, AMY section). We send our own strings (§5), so the table isn't needed.

**Size**, measured on the prebuilt files:

| File       | Raw     | gzip -9 |
| ---------- | ------- | ------- |
| `amy.js`   | 78 KB   | 22 KB   |
| `amy.wasm` | 4.88 MB | 3.77 MB |
| **Total**  | 4.96 MB | 3.79 MB |

About 3.9 MiB of the WASM is the Gamma9001 PCM (155 samples, 2,056,252 frames at 16 bits). The
engine also reserves 128 MiB of shared memory when it starts.

### 3.1 Slim builds, measured

Built from the same commit (`9c739c7`) with upstream's `EMSCRIPTEN_OPTIONS` unchanged, varying only
the sample set and optimisation level. Rebuilding the stock configuration first gave a WASM of
exactly the prebuilt file's size (4,878,509 bytes), so the toolchain matches upstream's.

| Build                                      | Flags                        | WASM raw | gzip -9 | brotli -11 |
| ------------------------------------------ | ---------------------------- | -------- | ------- | ---------- |
| Stock (`make web`)                         | `-DGAMMA9001 -O3`, drum blob | 4.88 MB  | 3.77 MB | 3.20 MB    |
| AMY's small default PCM set (`pcm_tiny.h`) | `-O3`                        | 877 KB   | 440 KB  | 375 KB     |
| No built-in PCM                            | `-DAMY_NO_BUILTIN_PCM -O3`   | 609 KB   | 225 KB  | 180 KB     |
| **No built-in PCM, optimised for size**    | `-DAMY_NO_BUILTIN_PCM -Os`   | 508 KB   | 203 KB  | 167 KB     |

The JS glue is 78 KB raw in every build. The smallest build played everything §5 tried as the stock
one did: built-in Juno 0, DX7 128 and piano 256, and our `junoToAmy` strings as user patches, with
levels within a few per cent of the stock build's. The MD-7's patches use no ROM PCM, so nothing is
lost. These builds still carry `src/patches.h` (§3, second bullet); leaving it out would shrink them
further, and it did (below).

| Build                                                                         | WASM raw | gzip -9 | brotli -11 |
| ----------------------------------------------------------------------------- | -------- | ------- | ---------- |
| **Committed: no built-in PCM, `-Os`, one-patch table (`-DAMY_ONLY_PATCH=0`)** | 371 KB   | 179 KB  | 148 KB     |

The committed `amy.js` is 54 KB raw and 15 KB gzipped (the 78 KB of §3.1 included upstream's connector
and generated JS API). In total that is 425 KB raw, 194 KB gzipped.

**Emscripten version.** Upstream CI pins emsdk **4.0.22** (`.github/workflows/c-cpp.yml`). The
current release (7.0.4 when tried) fails the link with undefined `pthread_*` symbols from miniaudio
under `-sAUDIO_WORKLET -sWASM_WORKERS`, as upstream's comment there says. Our build must pin the
same version and move only when upstream does.

Either way it loads only when someone presses Play with no MD-7 connected, so it never touches the
first page load.

## 4. What it needs from the page

Tried against our own policy: a scratch server sent `public/_headers`'s CSP and COOP, with each
change below switched on or off.

| Need                                 | Why                                                     | Our headers today                                | Result without it                                                              |
| ------------------------------------ | ------------------------------------------------------- | ------------------------------------------------ | ------------------------------------------------------------------------------ |
| `'wasm-unsafe-eval'` in `script-src` | Compiling any WASM                                      | `script-src 'self'`                              | `CompileError`: the module never loads                                         |
| Cross-origin isolation               | Shared `WebAssembly.Memory` passed to the Audio Worklet | COOP `same-origin`, **no COEP**                  | Module loads; starting audio fails in the worklet (`processorOptions` is null) |
| AudioWorklet                         | The audio thread                                        | Allowed: worklets fall under `script-src 'self'` | —                                                                              |
| A user gesture                       | Starting an `AudioContext`                              | Play is a click                                  | —                                                                              |

So the change is:

- `script-src 'self' 'wasm-unsafe-eval'`. This allows WebAssembly compilation only, not `eval`.
- `Cross-Origin-Embedder-Policy: require-corp`. The app loads nothing from another origin, so
  nothing should break; `credentialless` would do as well.

`worker-src 'none'` can stay: the worklet loads `amy.js` from our origin with `addModule`, and no
`Worker` is created. Permissions-Policy is unchanged, since audio output needs no permission. The
`enable-threads.js` service worker is not needed, because Cloudflare sends real headers.

Per `AGENTS.md`, the change goes into `public/_headers` and `src/test/security-headers.test.ts`
together, with the reason in the pull request. Vite's dev and preview servers need the same two
headers, or the feature only works in production.

## 5. Playing a factory patch

The throwaway page (scratchpad, not committed) loaded upstream's `amy.js` and `amy.wasm` unchanged,
then sent wire messages through `amy_add_message`:

1. `K1024u<string>`: store our string as user patch 1024 (`u` is `patch_string`; 1024–1055 are RAM
   patch slots).
2. `i1K1024iv4Z`: load it on synth 1 with four voices.
3. `i1n48l1Z` … `i1n48l0Z`: note on and off, then E3 and G3, the preview's notes.

The strings came from `junoToAmy(junoFactoryPatch(n))` for patches 0, 2, 3, 6 and 14. An analyser
node beside the output measured the result in Chromium, with the context at 48 kHz:

| Check                                  | Result                                                  |
| -------------------------------------- | ------------------------------------------------------- |
| Audio start                            | 32 ms after the click, once the module had loaded       |
| A11 Brass Set 1 (16′), notes 57 and 69 | 109.8 Hz and 220.2 Hz: an octave down, as 16′ should be |
| A13 Trumpet (8′), notes 57 and 69      | 220.2 Hz and 440.4 Hz                                   |
| Our patch 0 against AMY's built-in 0   | Same pitch and main harmonics; level within 0.8 dB      |
| Release                                | Back to −68 dB after the last note off                  |
| Built-in DX7 128 and piano 256         | Both sound                                              |
| Patch 0 edited (VCF 20, attack 90)     | Fades in over ~0.5 s where the original starts at full  |

Our strings must be sent as user patches. Upstream's built-in table is no longer the MD-7's: 31 of
the 128 Juno strings differ from ours (and so from the MD-7's), the loud patches that upstream has
since trimmed with `_PATCH_GAIN_MODS` (ref 08 §1.3).

## 6. Does it sound like the MD-7?

Not verified, and it can't be without the unit. What is known:

- Our Juno strings are byte-identical to the MD-7's table (ref 08 §1.3), and the browser plays them
  at the right pitch, as upstream AMY's own patch would sound.
- The MD-7 runs an older, locally patched AMY (ref 04's key files: 48 kHz, file-streamed PCM and
  other changes) on an ESP32-S3, with its own gain chain after AMY (ref 04 §1) and the sticky filter
  and ADSR overrides (ref 04 §5). Upstream has moved on since. Filters, envelopes and levels may have
  changed in between, so treat it as "the patch as AMY plays it", not a recording of the device.
- The DX7 strings are byte-identical to the MD-7's too, but they were written for its older engine,
  and the browser's synth changes one value to play them (§8 item 7).

A hardware pass should record a few patches from the MD-7 and from the browser and compare them.

## 7. Recommendation

**Adopt, with our own build.** AMY is MIT, it plays our strings correctly, and the header cost is
two well-understood changes. But don't vendor upstream's `docs/amy.js` and `amy.wasm` as they are:

- They are 3.8 MB gzipped, nearly all drum samples we don't need and whose source isn't stated.
  Without them the engine is 203 KB gzipped (§3.1).
- They carry the built-in DX7 table derived from Yamaha's voices.
- `amy.js` is a classic script that sets globals and includes upstream's demo connector, whose
  start function calls `WebMidi.enable({ sysex: true })` when the webmidi library is on the page.
  We kept `sysex: false` until 2026-12-14; the editor now asks for SysEx itself, on connect.

Building our own from a pinned AMY commit fixes all three. Dropping the idea would leave the Patches
screen silent until MIDI-in firmware ships, and even then only with the unit attached.

## 8. Follow-up work (if adopted)

1. **WP0: the build. Done.** `scripts/build-amy.sh` (`npm run build:amy`) fetches AMY at the
   pinned commit `9c739c7` and emsdk 4.0.22 into the git-ignored `.amy-build/`, then calls `emcc`
   directly with AMY's own source list, `CFLAGS` and `EMSCRIPTEN_OPTIONS` minus the Linux and macOS
   MIDI layers (§3.1), `-DAMY_NO_BUILTIN_PCM -Os` and no Gamma9001. Its output, `amy.js` and
   `amy.wasm`, is **committed** in `public/amy/9c739c7/` (with a README naming the commit, emsdk and
   flags), so Cloudflare's `npm run build` needs no Emscripten. It is not built in CI: the
   `AMY build` workflow reruns the script on pull requests that touch the script or those files and
   fails if the bytes differ. Upstream's `amy_connector.js` is not appended, so nothing here enables
   Web MIDI with `sysex: true`.

   The built-in patch table is gone without patching AMY's source: `-DAMY_ONLY_PATCH=0` (a switch
   in `src/patches.c` for flash-starved targets) leaves only Juno patch 0, and the optimiser drops
   the other 390 strings, DX7 voices included. Sending built-in patch numbers other than 0 now logs
   "not built in" and does nothing; we send our own strings as user patches (`K1024u…`).

   Final size: **`amy.wasm` 370,742 bytes (178,858 gzipped, 148,465 brotli), `amy.js` 54,242 bytes
   (14,757 gzipped)**. Rebuilt twice, the bytes are identical. Startup, as upstream's
   connector does it: `amy_start_web()` once the module has loaded, then `amy_live_start_web()`
   (asynchronous, from a user gesture) to start audio.

2. **WP0: headers. Done.** `'wasm-unsafe-eval'` and COEP in `public/_headers`,
   `src/test/security-headers.test.ts`, and Vite's dev and preview `server.headers`. The AMY folder
   also gets an immutable `Cache-Control`, as its name holds the commit.
3. **Notices. Done.** AMY, miniaudio and Emscripten in `THIRD_PARTY_NOTICES.md`, naming the build script.
4. **`src/lib/patches/`: a player. Done.** `synth.ts` holds the `PatchSynth` interface and what is
   sent to AMY: `x0,0,0k0Z` (effects off), `K1024u<string>` and `i1K1024iv4Z` on every Play, so an
   edit is heard, then the preview's notes through `playPatchPreview`, which now takes a note
   sender and so serves MIDI and the browser alike. `amy-engine.ts` loads `amy.js` as a classic script on the first Play, never
   on page load, and calls `amy_start_web_no_synths()` and `amy_live_start_web()`. It uses that
   start in place of `amy_start_web()`, which also plays a start-up bleep and sets up default
   synths. It waits for `amy_sysclock()` to move, which it does only once audio renders. Failures
   are codes: `synth.not-isolated`, `synth.load-failed`, `synth.start-failed`. The app gets the
   synth from `Device.synth`; the emulator's is silent.
5. **Patches screen. Done.** Play works on the 128 Juno-106 patches with no MD-7 attached, and
   `usePatchPreview` sends the notes to the MD-7 instead once `PATCH_PREVIEW_SUPPORTED` is on and
   one is connected. The Juno panel is editable. An edit is saved as the user's own version of that
   factory patch (`PatchMeta.juno`, its 18 bytes of tone data in hex, in the `patchMeta` store),
   and Reset to factory deletes it. Piano and AMYboard patches got Play in item 8, DX7 patches
   in item 7. Measured in the dev server (Chromium, an
   `AnalyserNode` beside the output): A11 Brass Set 1 peaks at C3 and E3 an octave down (64 Hz and 82 Hz) with a spectral centre of 275 Hz;
   edited to 4′ with the cutoff full up it peaks two octaves higher, centre 1,049 Hz; reset, it is
   back to 267 Hz at the same peak level.
6. **Playwright. Done.** `e2e/patch-preview.e2e.ts` edits a patch, presses Play and reads what
   reached a stand-in `amy.js`, then reloads and resets. A second journey starts the real engine
   and checks that no error follows. Audio itself isn't asserted.
7. **DX7. Done.** `dx7ToAmy` in `src/lib/patches/dx7-amy.ts` ports the older `fm.py` (AMY
   `9cdf615`, MIT) and builds the MD-7's string for all 128 factory voices byte for byte, checked
   against `src/test/fixtures/dx7-amy.ts` and, in `conformance/patches.test.ts`, the firmware's
   table. Play sends that string to the browser's synth, which makes two changes (`synth.ts`):

   - The algorithm osc's base frequency goes from `f0` to `f440`. The MD-7's engine reads 0 as
     "follow the note"; AMY `9c739c7` reads it as 0 Hz and no note sounds. Its own `fm.py` now
     writes 440.
   - Chorus and EQ are switched off before every patch. Only Juno strings set them, so a DX7 patch
     would otherwise keep those of the Juno patch played before it. They are global on the MD-7 too
     (ref 08 §1.2); the preview plays each patch on its own.

   Measured in the dev server as in item 5: DX7 BRASS 1 has its harmonics on the preview's notes
   and measures the same before and after a Juno patch with chorus and the high-pass on (spectral
   centre about 760 Hz on C3; about 2,450 Hz without the reset). All 128 voices sound with four
   notes held on the four-voice synth (eight oscs a voice). TAKE OFF and EVOLUTION take two to three
   seconds to swell, so they are faint in the preview's half-second notes.

8. **Keyboard, phrase, piano, AMYboard and a DX7 editor. Done.** Play is now a phrase of under
   three seconds (`preview.ts`), and a 13-key keyboard on the Patches screen holds notes for as
   long as a key is down, so TAKE OFF and EVOLUTION can swell. A patch is loaded only when it
   differs from the one loaded, so held notes aren't cut off. The piano and AMYboard patches play
   with the build as it is: the piano uses AMY's interpolated partials, which are compiled in, not
   PCM samples (`wire.ts`, from AMY's `src/patches.h`; a piano voice is 25 oscs of AMY's 250).
   Neither has been compared with the MD-7's. The DX7 panel is editable, saved as
   `PatchMeta.dx7`, the voice's 156 VCED bytes in hex. `dx7ToAmy` leaves out keyboard scaling,
   velocity sensitivity, LFO delay, transpose and the sync switches (ref 08 §2.2), and the editor
   says that changing them isn't heard.

   Every factory Play was run through the real engine: 249 sound, and nine Juno-106 patches are
   silent. Eight have every oscillator off (A82, B27, B28, B35, B36, B66, B75, B85), relying on the
   Juno's filter whistling by itself, which AMY's doesn't, and B23 has a VCA level of zero. Their
   Play and keys are disabled, with the reason, until an edit gives them a sound (`silentPatch`).
   The strings are the MD-7's own, so it may well be silent on these too.

9. **Hardware pass.** Compare recordings of a few patches from the MD-7 and the browser (§6).
