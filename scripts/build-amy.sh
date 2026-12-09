#!/usr/bin/env bash
# Builds AMY, the MD-7's synth engine, for the browser: public/amy/<AMY commit>/amy.js and amy.wasm.
# The output is committed, so a deploy (`npm run build`) needs no Emscripten. CI runs this script
# and fails if the committed bytes differ. The reasons for each choice are in
# docs/plan/amy-in-browser.md (§3.1 sizes, §4 headers, §8 follow-up work).
#
# It fetches AMY and Emscripten (emsdk) at pinned commits into .amy-build/ (git-ignored), builds with
# `emcc` directly, and copies only Emscripten's output. AMY's source is never committed.
#
# To bump AMY, change AMY_SHA and re-run. Move EMSDK_VERSION only when AMY's own CI does: emsdk 7.x
# fails the link with undefined pthread_* symbols (AMY's .github/workflows/c-cpp.yml pins 4.0.22).
set -euo pipefail

AMY_REPO=https://github.com/shorepine/amy.git
AMY_SHA=9c739c701c5406078df08e7e69264a2b08bf112d

EMSDK_REPO=https://github.com/emscripten-core/emsdk.git
EMSDK_VERSION=4.0.22
# The commit the emsdk 4.0.22 tag points at.
EMSDK_SHA=15915cad554b707837024dc2758b6a1c5b94b036

here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
root="$(cd "$here/.." && pwd)"
work="$root/.amy-build"
amy_dir="$work/amy"
emsdk_dir="$work/emsdk"
out_dir="$root/public/amy/${AMY_SHA:0:7}"

# Shallow checkout of one commit.
fetch() {
  local repo=$1 sha=$2 dir=$3
  if [ -d "$dir/.git" ] && [ "$(git -C "$dir" rev-parse HEAD 2>/dev/null)" = "$sha" ]; then
    # Undo any edit an earlier run made, so every build starts from the pinned source.
    git -C "$dir" checkout --quiet --force HEAD
    git -C "$dir" clean --quiet --force -d
    return
  fi
  rm -rf "$dir"
  git init --quiet "$dir"
  git -C "$dir" remote add origin "$repo"
  git -C "$dir" fetch --quiet --depth 1 origin "$sha"
  git -C "$dir" -c advice.detachedHead=false checkout --quiet FETCH_HEAD
}

mkdir -p "$work"
fetch "$AMY_REPO" "$AMY_SHA" "$amy_dir"
fetch "$EMSDK_REPO" "$EMSDK_SHA" "$emsdk_dir"

# Installing is a no-op once the version is there.
"$emsdk_dir/emsdk" install "$EMSDK_VERSION"
"$emsdk_dir/emsdk" activate "$EMSDK_VERSION" >/dev/null
# shellcheck disable=SC1091
EMSDK_QUIET=1 source "$emsdk_dir/emsdk_env.sh"

found="$(emcc --version | head -n 1)"
case "$found" in
  *"$EMSDK_VERSION"*) ;;
  *)
    echo "Expected Emscripten $EMSDK_VERSION, found: $found" >&2
    exit 1
    ;;
esac

cd "$amy_dir"

# AMY's built-in patch table (src/patches.h) is not needed: the editor sends its own patch strings
# as user patches (`K1024u<string>`). Its patches 128-255 are DX7 voices, many matching Yamaha's
# ROM, which this repository keeps out. AMY has a build switch for this, so no source is patched:
# -DAMY_ONLY_PATCH=0 leaves only Juno patch 0 in the table (src/patches.c, "A build with one
# built-in patch") and the optimiser drops the rest of the text.

# From AMY's Makefile at the pinned commit: SOURCES without src/macos_midi.m and src/linux_midi.c
# (native MIDI layers that have no place in a WASM build; `make web` would pass the macOS one on a Mac).
sources=(
  src/algorithms.c src/amy.c src/envelope.c src/examples.c src/parse.c
  src/filters.c src/oscillators.c src/pcm.c src/interp_partials.c src/custom.c
  src/delay.c src/log2_exp2.c src/patches.c src/transfer.c src/sequencer.c
  src/libminiaudio-audio.c src/instrument.c src/amy_midi.c src/api.c src/midi_mappings.c
  src/cv_trigger.c src/note_output.c
)

# CFLAGS from the Makefile without -DAMY_ALSA, -DMACOS and -O3 (replaced by -Os below).
cflags=(
  -Wall -Wno-strict-aliasing -Wextra -Wno-unused-parameter -Wpointer-arith
  -Wno-float-conversion -Wno-missing-declarations -DAMY_WAVETABLE
)

# The Makefile's table-driven C API exports, read from the pinned source.
c_api_exports="$(sed -n 's/^AMY_C_API_EXPORTED_FUNCTIONS = //p' src/amy_c_api_exports.mk)"
exports="['_amy_add_event','_amy_live_stop','_amy_set_external_input_buffer','_amy_live_start_web','_amy_live_start_web_audioin','_amy_start_web','_amy_start_web_no_synths','_malloc','_free','_size_of_amy_event','_cos_lut','_amy_set_external_hook_context','_amy_get_external_hook_context',$c_api_exports]"

# EMSCRIPTEN_OPTIONS from the Makefile: an Audio Worklet and wasm workers through miniaudio, shared
# memory, MODULARIZE as `amyModule`.
emscripten_options=(
  -s WASM=1 --bind
  -DMA_ENABLE_AUDIO_WORKLETS -sAUDIO_WORKLET=1 -sWASM_WORKERS=1
  -sSTACK_SIZE=128000
  -sMODULARIZE -s 'EXPORT_NAME="amyModule"'
  -s "EXPORTED_RUNTIME_METHODS=['cwrap','ccall','HEAPU8','wasmMemory']"
  -s "EXPORTED_FUNCTIONS=$exports"
  -s SUPPORT_LONGJMP=emscripten
  -s INITIAL_MEMORY=128mb -s TOTAL_STACK=64mb -s ALLOW_MEMORY_GROWTH=1
  -s ASYNCIFY -s ASYNCIFY_STACK_SIZE=128000
)

# Ours: no built-in PCM samples and no Gamma9001 drum banks (no -DGAMMA9001, no drum blob), the
# one-patch table above, and size optimisation (docs/plan/amy-in-browser.md §3.1).
ours=(-DAMY_NO_BUILTIN_PCM -DAMY_ONLY_PATCH=0 -Os)

build_dir="$work/out"
rm -rf "$build_dir"
mkdir -p "$build_dir"
emcc "${sources[@]}" "${cflags[@]}" "${ours[@]}" "${emscripten_options[@]}" -o "$build_dir/amy.js"

# Only Emscripten's output ships. Upstream's docs/amy.js appends src/amy_connector.js, which
# enables Web MIDI with sysex: true; this repository keeps sysex: false.
rm -rf "$out_dir"
mkdir -p "$out_dir"
cp "$build_dir/amy.js" "$build_dir/amy.wasm" "$out_dir/"
# Emscripten marks the .wasm executable; the committed mode must not depend on that.
chmod 644 "$out_dir/amy.js" "$out_dir/amy.wasm"

cat >"$out_dir/README.md" <<EOF
# AMY for the browser

Generated by \`scripts/build-amy.sh\`. Don't edit these files: CI rebuilds them and fails if the
bytes differ.

- AMY: [shorepine/amy](https://github.com/shorepine/amy) at commit \`$AMY_SHA\` (MIT)
- Emscripten: \`$EMSDK_VERSION\` through emsdk commit \`$EMSDK_SHA\`
- Files: \`amy.js\` (Emscripten's glue, an Audio Worklet and wasm workers, \`amyModule\`) and
  \`amy.wasm\`. Upstream's \`amy_connector.js\` is not included.
- Flags: \`emcc\` on AMY's \`src/*.c\` as listed in the script, with AMY's own \`EMSCRIPTEN_OPTIONS\`,
  \`-DAMY_WAVETABLE\`, \`-DAMY_NO_BUILTIN_PCM\`, \`-DAMY_ONLY_PATCH=0\` and \`-Os\`. No
  \`-DGAMMA9001\` and no drum samples.
- Needs \`'wasm-unsafe-eval'\` in \`script-src\` and cross-origin isolation (COOP and COEP): see
  \`public/_headers\` and \`docs/plan/amy-in-browser.md\`.

The notices for AMY, miniaudio and the Emscripten runtime are in \`THIRD_PARTY_NOTICES.md\`.
EOF

ls -l "$out_dir"
echo "Built AMY $AMY_SHA with Emscripten $EMSDK_VERSION into $out_dir"
