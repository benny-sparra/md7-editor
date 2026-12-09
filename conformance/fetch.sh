#!/usr/bin/env bash
# Fetches the pinned MD-7 sound-engine firmware sources and the cJSON they build against into
# conformance/vendor/ (git-ignored), then extracts the two static WAV parsers verbatim.
#
# To bump the firmware, change FIRMWARE_SHA (full SHA) and re-run. See conformance/README.md.
set -euo pipefail

FIRMWARE_REPO=https://github.com/moriarty486/md7_sound_engine_amy.git
FIRMWARE_SHA=b40ebb4a36ab0117a9c44366094f19e6845d33b8

# The firmware builds with ESP-IDF v5.5.3 (`.vscode/settings.json` in the firmware repo), whose
# `components/json` uses cJSON as a submodule pinned at v1.7.19.
CJSON_REPO=https://github.com/DaveGamble/cJSON.git
CJSON_SHA=c859b25da02955fef659d658b8f324b5cde87be3

FIRMWARE_FILES=(
  main/load_info.c
  main/load_info.h
  main/sd_card_bridge.cpp
  main/sd_card_bridge.h
  main/amy/transfer.c
  main/amy/transfer.h
  main/amy/patches.h
)

here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
vendor="$here/vendor"

# Shallow, blob-filtered, sparse checkout of one commit.
fetch() {
  local repo=$1 sha=$2 dir=$3
  shift 3
  if [ -d "$dir/.git" ] && [ "$(git -C "$dir" rev-parse HEAD 2>/dev/null)" = "$sha" ]; then
    git -C "$dir" sparse-checkout set --no-cone "$@"
    return
  fi
  rm -rf "$dir"
  git init --quiet "$dir"
  git -C "$dir" remote add origin "$repo"
  git -C "$dir" sparse-checkout set --no-cone "$@"
  git -C "$dir" fetch --quiet --depth 1 --filter=blob:none origin "$sha"
  git -C "$dir" -c advice.detachedHead=false checkout --quiet FETCH_HEAD
}

mkdir -p "$vendor"
fetch "$FIRMWARE_REPO" "$FIRMWARE_SHA" "$vendor/firmware" "${FIRMWARE_FILES[@]/#//}"
fetch "$CJSON_REPO" "$CJSON_SHA" "$vendor/cJSON" /cJSON.c /cJSON.h /LICENSE

"$here/extract.sh" "$vendor/firmware" "$vendor/extracted"
echo "Fetched firmware $FIRMWARE_SHA and cJSON $CJSON_SHA into $vendor"
