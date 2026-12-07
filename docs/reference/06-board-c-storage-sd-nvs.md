# 06 — Board C storage: NVS and SD card

Source repo: `md7_sound_engine_amy` (Board C). Line numbers refer to the snapshot read for this
document. Sound engine behaviour is covered in doc 04.

Short version: **Board C stores almost nothing about sounds.** NVS holds five one-byte
settings. The SD card holds the user's WAV files, one JSON manifest (`load_info.json`) and mic
takes. No patch, filter, ADSR, FX or sequencer data is persisted on Board C. That is Board A's
job, or nobody's.

---

## 1. NVS (internal flash)

Partition table (`partitions.csv`): `nvs` at 0x9000, size 0x6000 (24 KB). There is also a
`spiffs` partition (0x410000, 0xBF0000 ≈ 12 MB) that **no Board C code mounts or uses**.
`nvs_flash_init()` erases and re-inits on `NO_FREE_PAGES` / `NEW_VERSION_FOUND`
(`main/main.cpp:153-159`).

Every key MD-7 code reads or writes:

| Namespace  | Key         | Type | Values / default                    | Meaning                                                                | Written by                                                                                                                      | Read by                                                                                                |
| ---------- | ----------- | ---- | ----------------------------------- | ---------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| `md7_midi` | `ble`       | u8   | 0/1, default 0                      | BLE-MIDI + BLE-HID enabled                                             | `midi_out_set_enabled` (`main/midi_out.c:115-121`) via `CMD_MIDI_CFG` bit 0                                                     | `midi_out_init` (`:74-86`)                                                                             |
| `md7_midi` | `usb`       | u8   | 0/1, default 0                      | USB-MIDI/HID **device** role. Changing it reboots                      | same (`:119`) via `CMD_MIDI_CFG` bit 1                                                                                          | `midi_out_usb_requested` (`:56-63`) at boot decides whether the USB audio host starts (`main.cpp:185`) |
| `md7_midi` | `ch`        | u8   | 1..16, default 1 (out of range → 1) | MIDI out channel                                                       | `midi_out_set_channel` (`:143-155`) via `CMD_MIDI_CFG` byte 2                                                                   | `load_channel` (`:65-72`)                                                                              |
| `system`   | `usb_audio` | u8   | 0/1, default 0                      | USB Audio **host** role (USB headset/speaker/mic). Changing it reboots | `usb_audio_host_set_enabled` (`main/usb_audio_host.c:766-788`) via `CMD_SET_USB_AUDIO`, or forced to 0 when USB-MIDI is enabled | `usb_audio_host_is_enabled` (`:675-684`)                                                               |
| `system`   | `dual_out`  | u8   | 0/1, default 0                      | Keep the speaker on while headphones are plugged                       | `es8388_set_dual_out` (only on change) (`main/es8388_bridge.cpp:228-243`, `:69-76`) via `CMD_SET_DUAL_OUT`                      | `es8388_dual_out_init` at boot, unless Board A already pushed a value (`:245-257`)                     |

`ble` and `usb` are mutually exclusive. If both are requested, USB wins and BLE is cleared
(`midi_out.c:41-47`).

Not persisted on Board C (RAM only; Board A re-pushes them): speaker volume (default 80 %),
headphone volume (60 %), USB speaker volume (100 %), USB mic gain (50 %; a header comment claims
it is persisted, but it is not), master volume, every sound parameter, DJ mixer, sequencer and
looper state, MIDI-out note counters.

ESP-IDF itself may also keep PHY calibration and BLE bonding records in NVS under its own
namespaces. MD-7 code never touches these.

---

## 2. SD card: hardware and filesystem

- SDMMC host slot 1, **4-bit** bus. CLK 15, CMD 7, D0 4, D1 5, D2 6, D3 9
  (`main/pin_config_c.h`). The card-detect pin 8 is defined but unused.
- Clock 40 MHz ("high speed"), falling back to 20 MHz if the mount fails
  (`main/sd_card_bridge.cpp:15-21`, `:203-211`).
- Mounted at **`/sdcard`** via `esp_vfs_fat_sdmmc_mount`, `format_if_mount_failed = false`,
  `max_files = 24`, allocation unit 16 KB (`:195-199`). A failed mount dumps sector 0 / MBR to the
  log (`sd_probe_boot_sectors`, `:95-173`).
- Filesystem: FAT (FatFs) with long file names (`CONFIG_FATFS_LFN_HEAP`, `MAX_LFN = 255`).
  `sdkconfig.defaults:54-58` notes the IDF build has `FF_FS_EXFAT = 1`, so **FAT32 and exFAT** are
  both expected to mount. FAT32 is the safe choice for an editor to recommend. Board C never
  formats a card.
- Mount happens once at boot (`uart_slave_c_init`, `uart_slave_c.c:1767`). No hot-plug handling:
  only `CMD_DIAG_SD` retries the mount (`uart_slave_c.c:507-510`).
- AMY streams WAVs through custom file hooks: a 20-handle pool (`AMY_SD_MAX_OPEN_FILES 21`, handle
  0 reserved), each with a 16 KB stdio buffer (`sd_card_bridge.cpp:40-86`).

## 3. SD card layout

There is no required directory structure. Board C only cares about these paths:

| Path                                                                          | Created by                                 | Purpose                                                                          |
| ----------------------------------------------------------------------------- | ------------------------------------------ | -------------------------------------------------------------------------------- |
| `/sdcard/load_info.json`                                                      | Board C (`load_info.c:25`)                 | **Slot manifest + key kit**: the single source of truth for Beat & Sampler state |
| `/sdcard/load_info.json.tmp`                                                  | Board C (`:26`)                            | Atomic-write temp file, renamed over the real one                                |
| `/sdcard/MIC_TAKE_NN.WAV`                                                     | mic recorder (`mic_recorder.c:24`, `:101`) | Mic takes, **in the card root**                                                  |
| `/sdcard/*.wav`, `/sdcard/<dir>/…/*.wav`                                      | user / editor                              | Sample files. Any depth is allowed, subject to the path rules below              |
| `/sdcard/diag_sd.tmp`                                                         | `CMD_DIAG_SD`                              | Speed-test file, deleted afterwards                                              |
| `/sdcard/testdir/`, `testdir/empty/`, `root_tone.wav`, `testdir/sub_tone.wav` | `CMD_SD_MAKE_TEST` (debug)                 | Browser test content (`sd_card_bridge.cpp:355-364`)                              |
| `/sdcard/sdloop.tmp`                                                          | `sd_speed_loop.c`                          | Bench tool. **Never started** in this firmware                                   |

`.sf2` files show up in listings (flag 0x02), but SF2 loading is **not implemented**:
`sd_card_load_sf2` and `sd_card_list_presets` are stubs that return failure / 0 presets
(`sd_card_bridge.cpp:614-626`).

### Path and name rules (what Board A can address)

All file names on the wire are **relative to `/sdcard`** and may include sub-directories
(`"kits/808/kick.wav"`).

| Rule                            | Limit                                                                                                          | Source                                      |
| ------------------------------- | -------------------------------------------------------------------------------------------------------------- | ------------------------------------------- |
| No leading `/`, no `..`, no `:` | rejected                                                                                                       | `rel_path_ok`, `sd_card_bridge.cpp:257-264` |
| **Total relative path length**  | **≤ 95 chars** (`strlen < 96`) for load, probe, waveform and DJ, even though buffers are 121 bytes             | same                                        |
| File-name buffer                | 120 chars + NUL (`SD_MAX_FILENAME 121`)                                                                        | `sd_card_bridge.h:19`                       |
| Listed names                    | entries with names ≥ 121 bytes are skipped. Names starting with `.` are hidden (macOS `._*`)                   | `:289-293`                                  |
| Listing types                   | directories, `.wav`, `.sf2` (case-insensitive). Everything else is hidden                                      | `:300-301`                                  |
| **Entries per listing**         | **32 max** (`SD_LIST_MAX_ENTRIES`). The rest of a directory is silently cut off, in `readdir` (unsorted) order | `sd_card_bridge.h:22`, `:287`               |
| Listing request path            | < 96 bytes                                                                                                     | `uart_slave_c.c:834-840`                    |
| Slot names sent to Board A      | truncated to **20 chars** (Board A cache)                                                                      | `uart_slave_c.c:994`                        |
| Mic take names                  | ≤ 31 chars in `CMD_MIC_RESP`                                                                                   | `uart_slave_c.c:1083`                       |

Practical guidance for an editor that builds kits: keep each folder under 32 entries, keep the
full relative path ≤ 95 chars, and make the first 20 characters of each file name distinct
(that is all the device shows).

---

## 4. WAV format constraints

Two parsers apply, and a file must satisfy both:

1. **Board C probe/waveform parser** (`wav_parse_stream`, `sd_card_bridge.cpp:438-476`), used by
   `CMD_SLOT_SET`, `CMD_WAVEFORM`. It needs `RIFF`/`WAVE`, a `fmt ` chunk with
   `bits_per_sample == 16`, `channels ≥ 1`, and a non-empty `data` chunk. Other chunks are skipped
   (word-aligned). It does **not** check the format tag.
2. **AMY loader** (`wave_parse_header`, `main/amy/transfer.c:771-779`), used by every actual
   playback (WAV bank, DJ deck, patch sampler). It needs `audio_format == 1` (plain PCM),
   **16-bit**, `channels` 1 or 2, `sample_rate > 0`, and `fmt ` before `data`.

| Property                                     | Accepted                                                                              | Notes                                                                                                                                                                                                                                                                                                |
| -------------------------------------------- | ------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Encoding                                     | 16-bit signed LE PCM, format tag **1**                                                | `WAVE_FORMAT_EXTENSIBLE` (0xFFFE), 24-bit, 32-bit float and 8-bit all **fail to play**. Extensible files still pass the slot probe, so they look valid but stay silent (16-bit PCM extensible plays since [sound engine #2](https://github.com/moriarty486/md7_sound_engine_amy/pull/2), unreleased) |
| Channels                                     | 1 or 2                                                                                | Stereo streams in stereo. The waveform display treats interleaved stereo as one stream                                                                                                                                                                                                               |
| Sample rate                                  | any > 0                                                                               | Playback is resampled by pitch (`log2sr`). Native 48 kHz is ideal (engine and mic rate). 44.1 kHz is fine                                                                                                                                                                                            |
| Length (streamed: kit, freeplay, DJ)         | up to the u32 data size / FAT32 4 GB file limit                                       | Streamed from SD. Every open bank costs ~16 KB stdio + 2048-frame window + 16384-frame reverse-scrub buffer in PSRAM (`pcm.c:551-589`). `main.cpp` keeps 4 MB of PSRAM free for this                                                                                                                 |
| Length (patch sampler, `CMD_SLOT_PATCH_ARM`) | ≤ **524 288 frames after trim** (≈10.9 s @ 48 k, 11.9 s @ 44.1 k)                     | Decoded into PSRAM (`amy_bridge.cpp:1842`)                                                                                                                                                                                                                                                           |
| Root note                                    | MIDI 60 = native speed                                                                | `transfer_stored_bytes = 60` (`sd_card_bridge.cpp:383`)                                                                                                                                                                                                                                              |
| Loop points / `smpl` / `cue` chunks          | ignored                                                                               | One-shot only. RAM presets are loaded with loopstart = loopend = 0                                                                                                                                                                                                                                   |
| Waveform overview                            | files ≤ 2 MB of data are read in full. Larger files are sampled in 96 × 32 KB windows | `sd_card_bridge.cpp:510-606`                                                                                                                                                                                                                                                                         |

The generated test WAVs (`write_test_wav`, `:317-353`) and mic takes (`mic_recorder.c:45-63`) are
the canonical form: 44-byte header, PCM, 16-bit, 48 kHz.

---

## 5. Slots, banks and the kit

These three concepts are **independent** (`load_info.h:25-28`):

| Concept      | Range                                                                                  | Persisted?                   | What it is                                                                                                                                                  |
| ------------ | -------------------------------------------------------------------------------------- | ---------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Slot**     | **258..359** (102 slots, `LI_SLOT_BASE 258`, `LI_SLOT_COUNT 102`, `load_info.h:49-50`) | yes, in `load_info.json`     | A _file record_: name + trim + format + pitch. Numbered right after the 258 factory patches, so Board A's browser shows patches 0–257 followed by user WAVs |
| **WAV bank** | 0..15 (`SD_WAV_BANKS`) → AMY file preset 240..255                                      | no (RAM, reopened on demand) | An open, streamable file. Convention: 0/1 = DJ decks, 2..14 = kit keys (key k → bank 2+k), 15 spare                                                         |
| **Kit**      | 13 keys (C4..B4 + high C, notes 60..72)                                                | yes (`kit` array)            | Key → slot map for Beat & Sampler                                                                                                                           |

At boot, `load_info_restore()` (`load_info.c:249-292`) **only parses** the JSON. No bank is
opened. Board A then:

1. waits for `load_info_ready()` (`SLOT_LIST_REQ` stays silent and `KIT_GET` returns ok = 0 until
   then),
2. syncs slot names (`CMD_SLOT_LIST_REQ`) and the kit (`CMD_KIT_GET`),
3. opens banks when keys are assigned (`CMD_SLOT_BANK_LOAD slot, bank`, which resolves the full
   name from the JSON, or `CMD_SD_LOAD`),
4. sends `CMD_SAMPLER_KIT` / `CMD_SEQ_TRK_KIT` with `{slot, bank}` pairs.

Writes that change the JSON: `CMD_SLOT_SET`, `CMD_TRIM_SET`, `CMD_SLOT_PITCH_SET`,
`CMD_KIT_SET`. Each one rewrites the whole file. `load_info_note_unload()` (remove a slot) exists
(`load_info.c:326-335`) but **nothing calls it**: there is no UART command to delete a slot record.

---

## 6. `load_info.json`: full schema

Path `/sdcard/load_info.json`. Maximum **65 536 bytes** (`LOAD_INFO_MAX_BYTES`, `load_info.c:27`).
A larger or empty file is ignored and the device starts with no slots. Parsed with cJSON.
Written pretty-printed (`cJSON_Print`), via `load_info.json.tmp` then `rename`, so a power cut can
never leave a half-written manifest (`load_info.c:176-241`).

### As written by firmware (version 3)

```json
{
  "version": 3,
  "trim_unit": "frames",
  "kit": [258, 259, 260, 65535, 65535, 65535, 65535, 65535, 65535, 65535, 65535, 65535, 65535],
  "slots": [
    {
      "slot": 258,
      "file": "kits/808/KICK_808.wav",
      "start": 0,
      "end": 0,
      "sample_rate_hz": 48000,
      "channels": 1,
      "frames": 21600,
      "duration_ms": 450,
      "pitch": { "mode": "original", "base_note": 60, "fine_cents": 0 }
    },
    {
      "slot": 259,
      "file": "MIC_TAKE_03.WAV",
      "start": 1200,
      "end": 96000,
      "sample_rate_hz": 48000,
      "channels": 1,
      "frames": 144000,
      "duration_ms": 3000,
      "pitch": { "mode": "key-track", "base_note": 62, "fine_cents": -15 }
    }
  ]
}
```

### Field reference

| Field                    | Type                | Read?        | Written?          | Range / meaning                                                                                                                                                                                                                     | Source                                                                    |
| ------------------------ | ------------------- | ------------ | ----------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------- |
| `version`                | number              | **ignored**  | always `3`        | v1 had slot/file/start/end. v2 added format + pitch. v3 added `kit`. Comments in `load_info.h` still say 2                                                                                                                          | `:182`                                                                    |
| `trim_unit`              | string              | **ignored**  | always `"frames"` |                                                                                                                                                                                                                                     | `:183`                                                                    |
| `kit`                    | array of 13 numbers | yes          | yes               | Index 0..12 = keys C4..B4, high C. Values 258..359 = slot, anything else → `65535` (0xFFFF, unassigned). Non-numeric elements are skipped without using up a key position. Missing array → all unassigned                           | `:159-170`, `:184-188`, sanitised again in `load_info_set_kit` `:379-391` |
| `slots`                  | array of objects    | yes          | yes               | One object per populated slot, written in ascending slot order                                                                                                                                                                      | `:115-157`, `:189-212`                                                    |
| `slots[].slot`           | number (int)        | **required** | yes               | 258..359. Out-of-range entries are skipped with a warning. With duplicates, the last one wins                                                                                                                                       | `:118-128`                                                                |
| `slots[].file`           | string              | **required** | yes               | Path relative to `/sdcard`, truncated to 120 chars. Must also satisfy the ≤ 95-char path rule to be playable                                                                                                                        | `:130-131`                                                                |
| `slots[].start`          | number              | optional (0) | yes               | Trim start, **frame index** at the file's native rate                                                                                                                                                                               | `:132`                                                                    |
| `slots[].end`            | number              | optional (0) | yes               | Trim end, exclusive. **0 = end of file**                                                                                                                                                                                            | `:133`                                                                    |
| `slots[].sample_rate_hz` | number              | optional (0) | yes               | Informational, **but `CMD_SLOT_INFO` reports from this field, not from the file**                                                                                                                                                   | `:136-143`                                                                |
| `slots[].channels`       | number              | optional (0) | yes               | 1 / 2                                                                                                                                                                                                                               | same                                                                      |
| `slots[].frames`         | number              | optional (0) | yes               | Whole-file frame count. `SLOT_INFO` returns ok = 0 if `sample_rate_hz` or `frames` is 0                                                                                                                                             | same, `uart_slave_c.c:1113-1119`                                          |
| `slots[].duration_ms`    | number              | optional (0) | yes               | `frames × 1000 / rate`. Not used when reading (SLOT_INFO recomputes it)                                                                                                                                                             | `:244-247`                                                                |
| `slots[].pitch`          | object              | optional     | yes               | Defaults: original / 60 / 0                                                                                                                                                                                                         | `:144-155`                                                                |
| `pitch.mode`             | string              | yes          | yes               | `"key-track"` → mode 1. Anything else → `"original"` (0). **Stored only.** Playback ignores the mode. Key tracking comes from `CMD_SAMPLER_MODE`'s keytrack byte                                                                    | `:151-152`                                                                |
| `pitch.base_note`        | number              | yes          | yes               | MIDI note. **It works as a transpose, not a root note:** playback rate = `2^((base_note − 60 + fine/100)/12)`, so `72` plays the sample an octave _higher_. Via UART it is limited to 36..84 (60 ± 24). The JSON may hold any int16 | `amy_bridge.cpp:1355-1362`, `uart_slave_c.c:1228-1236`                    |
| `pitch.fine_cents`       | number              | yes          | yes               | −100..+100 via UART, any int16 in the file                                                                                                                                                                                          | same                                                                      |

Behavioural notes:

- **Format fields are not refreshed at boot.** The header comment (`load_info.h:35-37`) says they
  are re-measured "on every load/restore", but `load_info_restore()` only parses. They are only
  written by `CMD_SLOT_SET` (which probes the file). An editor writing the JSON **must fill
  `sample_rate_hz`, `channels`, `frames` (and `duration_ms`) correctly**. If it does not, the trim
  editor gets `ok = 0` and zero-length data.
- `CMD_SLOT_SET` with the **same** file name keeps trim and pitch. A **different** file resets
  trim to 0/0 and pitch to defaults (`load_info.c:302-307`).
- Trim is applied on every streamed note-on (`pcm_set_file_trim` + seek, `amy_bridge.cpp:1355-1378`)
  and once at patch-arm time (`:1916-1920`). `end > frames` or `start ≥ end` are tolerated
  (clamped / start reset to 0) on the patch-sampler path.
- The comments in `load_info.h:32-41` saying trim/pitch are "stored only, playback ignores" are
  **stale**. Both are used today. Only `pitch.mode` is ignored.
- Unknown keys are ignored when reading and **dropped** on the next firmware write. Do not store
  editor-private metadata in this file.

---

## 7. Mic recordings

| Property     | Value                                                                                                                                           | Source                               |
| ------------ | ----------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------ |
| Location     | card root: `/sdcard/MIC_TAKE_NN.WAV`                                                                                                            | `mic_recorder.c:24`, `:101`          |
| Numbering    | `NN = max(existing N) + 1`, `%02d` (01, 02 … 99, 100 …). Scans the root for `sscanf("MIC_TAKE_%d")`, so any file starting `MIC_TAKE_<n>` counts | `:76-89`                             |
| Format       | RIFF/PCM, 16-bit, **mono, 48 000 Hz**, 44-byte header                                                                                           | `:45-63`                             |
| Max length   | 30 s (1 440 000 frames), auto-stop                                                                                                              | `mic_recorder.h:25-27`, `:250`       |
| Header       | written with size 0, patched about every 256 chunks (~2 s) and at stop, so a power cut leaves a valid but shorter file                          | `:65-74`, `:249`                     |
| Cancel       | deletes the file                                                                                                                                | `:259-264`                           |
| Slot binding | none automatic. Board A must send `CMD_SLOT_SET` with the take's name                                                                           | `mic_recorder.h:4-8`                 |
| Requires     | USB audio host role + a 48 kHz mono 16-bit UAC mic streaming                                                                                    | `:95-99`, `usb_audio_host.c:316-321` |

**Known bug:** the ring buffer is `uint8_t *` (`mic_recorder.c:29`) but stores int16 samples, so
each sample is truncated to its low 8 bits (`:220`, `:243`). Takes recorded by this firmware are
expected to be corrupt (near-silent / noisy). An editor importing `MIC_TAKE_*` files should be
ready for this. Fixed on `main` by [#2](https://github.com/moriarty486/md7_sound_engine_amy/pull/2);
takes from older firmware stay corrupt.

---

## 8. What an editor can do with the SD card directly

The SD card is a plain FAT volume, and Board C re-reads the manifest at every boot. A desktop/web
editor (card in a reader, or via File System Access API) can do the following **without firmware
changes**:

| Task                          | How                                                                                                                           | Caveats                                                                                                                                |
| ----------------------------- | ----------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| Add samples                   | Copy 16-bit PCM (tag 1) mono/stereo WAVs, ideally 48 kHz, anywhere on the card                                                | ≤ 32 entries per folder, path ≤ 95 chars, first 20 chars of the name distinct, no `.`-prefixed names                                   |
| Convert/normalise             | Resample, trim silence, convert 24-bit/float/extensible → 16-bit PCM                                                          | Extensible headers silently fail on the device                                                                                         |
| Pre-assign slots              | Write `slots[]` entries (258..359) with **correct** `sample_rate_hz/channels/frames/duration_ms`                              | Board A syncs names at boot via `SLOT_LIST`                                                                                            |
| Pre-build a kit               | Write `kit[13]` with slot numbers                                                                                             | Banks still open when Board A assigns keys. Whether A re-opens kit keys from `KIT_GET` at boot is Board A behaviour (check A firmware) |
| Set trim                      | `start`/`end` frames                                                                                                          | `end` exclusive, 0 = EOF                                                                                                               |
| Set tuning                    | `pitch.base_note = 60 + semitones`, `fine_cents`                                                                              | Transpose semantics, see §6                                                                                                            |
| Prepare patch-sampler sources | Keep trimmed length ≤ 524 288 frames                                                                                          | Longer slots only work streamed                                                                                                        |
| Prepare DJ tracks             | Any length of WAV, 16-bit PCM                                                                                                 | Picked from the browser (32-entry limit per folder)                                                                                    |
| Back up / restore user state  | Copy `load_info.json` + the WAVs                                                                                              | It is the whole Board C user state                                                                                                     |
| Retrieve mic takes            | Copy `MIC_TAKE_*.WAV`                                                                                                         | See the truncation bug                                                                                                                 |
| Validate a card               | Parse `load_info.json`, check every `file` exists and passes both WAV parsers, flag names over the limits, check size < 64 KB |                                                                                                                                        |

Atomic-write convention: if the editor edits `load_info.json` in place, write a temp file and
rename it, as the firmware does. Remove a stale `load_info.json.tmp` if found.

**Needs firmware support** (not possible through the SD card alone):

- Anything about synth sounds: patch selection defaults, filter/ADSR/vibrato overrides,
  FX (reverb/chorus/echo are not even exposed over UART), master/output volumes, dual-out
  default. None of these are read from SD or NVS. AMY could load a user patch or wire-message
  script from a file, but no MD-7 code does it.
- User synth patches (AMY patches 1024+) or new factory banks: ROM-only today.
- SF2 import: stubs only.
- Loop points, multi-sample zones, velocity layers: the engine plays one-shots only.
- Deleting a slot record over the device UI/UART (no command). Editing the JSON offline works.
- Sequencer patterns, looper patterns, DJ cue state: not stored on Board C. Check Board A.
- Live, cable-connected editing: there is no host→Board C data path (MIDI/SysEx input is not
  parsed, doc 02/04 §13). Live editing would need a Board A or Board C firmware change. The
  smallest one would be forwarding USB/BLE MIDI SysEx into AMY's existing `parse_sysex()`, or a
  new A-side command that relays `CMD_SLOT_*`/`CMD_KIT_*`.
