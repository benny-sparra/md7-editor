# MD-7 Editor: v1 specification

Status: draft, 2026-12-02. Background is in `docs/reference/` (start with
`09-editor-feasibility.md`). Section references like "ref 06 §6" point there.

## 1. Purpose

v1 ships the parts of an MD-7 editor that work with the **current, unmodified firmware**. It also
lays out the screens and code so that live sound editing can be switched on once the firmware
supports it (§9).

The MD-7 has no remote parameter interface today. Its MIDI is output-only (ref 02), so v1 is
built on two things that do work. (MIDI input is in review upstream; see
[`upstream/firmware-progress.md`](upstream/firmware-progress.md). It changes nothing in v1 until a
firmware with it is released.)

1. The **SD card** (`load_info.json` and the WAV files). It holds all of the device's persistent
   sampler state, and Board C re-reads it at every boot (ref 06).
2. The device's **MIDI output**, which carries notes plus a CC1 velocity mirror (ref 02 §4).

## 2. Scope

### In v1

| ID  | Feature                                                                        | Transport                                                       |
| --- | ------------------------------------------------------------------------------ | --------------------------------------------------------------- |
| F1  | SD card: open, validate, back up                                               | File System Access API, or folder upload with download fallback |
| F2  | Sample library: import and convert WAVs, manage user slots 258–359, trim, tune | SD card                                                         |
| F3  | Kit editor: assign the 13 keys (C4–C5) to slots                                | SD card                                                         |
| F4  | Patch browser: the 258 factory patches with search and favourites              | Static data                                                     |
| F5  | Live monitor: device detection, key display, velocity, channel                 | Web MIDI input                                                  |
| F6  | Firmware-gated screens: Free Play sound panel, FX, settings, shown disabled    | None in v1                                                      |

### Not in v1

- Live parameter editing, remote patch select, sequencer and looper patterns (they need firmware, §9).
- Turntable control, mic recording, factory diagnostics, knob-feel configuration.
- SF2 import. The firmware only has stubs for it (ref 06 §3).
- Writing `load_info.json` fields the firmware would drop. Unknown keys are discarded on the
  next device write (ref 06 §6), so editor-only metadata lives in browser storage, never on the card.

## 3. Platform and constraints

| Concern                | Decision                                                                                                                                                                        |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Browsers               | Chromium (Chrome, Edge) first. Firefox is best effort: it loads and explains what is unsupported (see `docs/plan/README.md` §2).                                                |
| Card access (Chromium) | `showDirectoryPicker({ mode: 'readwrite' })` on the card root, with edits written in place.                                                                                     |
| Card access (fallback) | **Deferred past v1.** `<input type="file" webkitdirectory>` to read the card, with a **zip of changed files** to copy back. `CardStore` keeps room for it.                      |
| Web MIDI               | Requires HTTPS (`npm run dev`) and the user's permission. SysEx was not requested in v1; since 2026-12-14 it is, on connect only (`docs/plan/sysex-sync.md`).                   |
| Offline                | Fully client-side. No uploads, no network calls beyond static assets.                                                                                                           |
| Storage                | A local workspace: WAV bytes in OPFS, sample metadata, card snapshots and patch favourites/notes in IndexedDB; UI preferences in `localStorage` (see `docs/plan/README.md` §3). |
| i18n                   | Every string goes through `t()`. `en-GB` is complete.                                                                                                                           |

## 4. F1: SD card

### 4.1 Open

- The user picks the card root. The app reads `load_info.json` (if present) and walks the tree for
  `.wav` files, skipping names that start with `.`, the same rule as the device (ref 06 §3).
- A card without `load_info.json` is valid and treated as "empty manifest".
- A stale `load_info.json.tmp` is flagged and the user is offered its removal (ref 06 §8).

### 4.2 Validate

The validation engine (`src/lib/card/validate.ts`) returns typed issues with severity
`error` (won't work on the device), `warning` (works but will surprise) or `info`.

| Rule                                                                             | Severity                                                                             | Source    |
| -------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------ | --------- |
| `load_info.json` > 65 536 bytes or not valid JSON                                | error (the device ignores the file and boots with no slots)                          | ref 06 §6 |
| `slots[].slot` outside 258–359, or duplicated                                    | error / warning (the last one wins)                                                  | ref 06 §6 |
| `kit` not 13 entries, or a value that isn't a populated slot or 65535            | warning                                                                              | ref 06 §6 |
| Slot `file` missing on the card                                                  | error                                                                                |           |
| Relative path > 95 chars, or containing `..`, `:` or a leading `/`               | error                                                                                | ref 06 §3 |
| WAV not 16-bit PCM with format tag 1, or channels not 1/2                        | error ("will be silent")                                                             | ref 06 §4 |
| `WAVE_FORMAT_EXTENSIBLE` header                                                  | error, flagged specifically because the device shows it as valid but it stays silent | ref 06 §4 |
| `sample_rate_hz`, `channels` or `frames` missing, zero, or not matching the file | error (the trim page on the device breaks)                                           | ref 06 §6 |
| A folder with > 32 visible entries (dirs + `.wav` + `.sf2`)                      | warning: entries past 32 are hidden in the device browser                            | ref 06 §3 |
| Two names in a folder share their first 20 characters                            | warning: indistinguishable on the device                                             | ref 06 §3 |
| Trim `start ≥ end` (when `end ≠ 0`), or `end > frames`                           | warning                                                                              | ref 06 §6 |
| Trimmed length > 524 288 frames                                                  | info: too long for the 8-voice patch sampler, works only streamed                    | ref 06 §4 |
| `MIC_TAKE_*.WAV` present                                                         | info: may be corrupt (firmware bug)                                                  | ref 06 §7 |
| Non-ASCII or unusual punctuation in names                                        | warning                                                                              | manual    |

### 4.3 Save

- Writes follow the firmware's convention: write `load_info.json.tmp`, then replace
  `load_info.json` (ref 06 §8). Where the API can't rename, the app writes the real file directly
  and only after the content has been fully serialised.
- Output matches the firmware's: `version: 3`, `trim_unit: "frames"`, `kit`, and `slots`
  sorted by slot number, pretty-printed with two-space indentation.
- Every slot written carries **measured** `sample_rate_hz`, `channels`, `frames` and
  `duration_ms = floor(frames × 1000 / rate)`.
- **Backup** downloads a zip of `load_info.json` plus every referenced WAV, before the first write
  of a session and on demand.

## 5. F2: Sample library and slots

### 5.1 Slot list

A table of slots 258–359 (102 rows). Empty slots are shown collapsed. Each row shows: slot
number, display name (the first 20 characters, as on the device), file path, length,
rate/channels, trim, tuning, kit keys using it, and validation badges.

Actions: assign a file, replace the file, clear the slot, audition (Web Audio, using the trim and
tuning), and open the trim editor.

Clearing a slot removes its record from `slots[]` and sets any kit keys using it to 65535. The
device itself has no delete command (ref 06 §5), so the editor is the only way to do this.

Replacing the file resets trim to 0/0 and pitch to the defaults, matching the firmware's
`CMD_SLOT_SET` behaviour (ref 06 §6).

### 5.2 Import and convert

Drag in, or pick, audio files. The browser decodes anything it can (WAV of any depth or format,
AIFF, MP3, FLAC, OGG) and the app writes a **canonical MD-7 WAV**:

- RIFF/WAVE, 44-byte header, format tag 1, 16-bit signed LE, mono or stereo (kept as the source;
  an optional "mix to mono" setting).
- The sample rate is **resampled to 48 000 Hz** by default. 44 100 Hz can be kept as an option.
- Dither when reducing bit depth (TPDF). Optional peak normalise and trim-silence.
- Destination folder chosen by the user (default `samples/`). Names are sanitised to ASCII
  `[A-Za-z0-9 _-]`, kept within the path and 20-character rules, and de-duplicated.
- Files that are already canonical are copied byte for byte. Files that are already valid but not
  48 kHz are left alone unless the user asks to convert them.

The encoder (`src/lib/wav/`) is pure TypeScript and unit-tested. Decoding uses `AudioContext`
(`OfflineAudioContext` for resampling).

### 5.3 Trim and tune

- Waveform view with draggable start and end markers, zoom, and audition of the trimmed region.
- Trim is stored in **frames at the file's native rate**. `end` is exclusive, and `end = 0` means
  end of file. The UI shows ms and frames.
- Tuning: semitones −24..+24 and cents −100..+100, matching the device UI's range. They are written
  as `pitch.base_note = 60 + semitones` and `pitch.fine_cents`. Note that the firmware treats
  `base_note` as a **transpose** (72 plays an octave up, ref 06 §6). The UI labels it
  "Transpose" so it matches what the user hears.
- `pitch.mode` is written as `"original"` (stored but ignored by playback).

## 6. F3: Kit editor

- 13 pads laid out like the MD-7 key bed: five accidentals on top, C–B and C5 below.
- Each pad shows the assigned slot's name, or "Empty". Assign by drag-and-drop from the slot list
  or via a picker. Clear per pad.
- Audition by clicking a pad or playing the key on the connected MD-7 (F5 input). This works in
  any mode, because the device sends every played note.
- Saved to `kit[13]` (index 0..12 = notes 60..72; 65535 = empty).
- Note in the UI: the device reads the kit at boot, so the user should insert the card and power
  on the MD-7 for changes to take effect.

## 7. F4: Patch browser

- Data: `src/lib/patches/factory.ts`, generated from the patch-name table in ref 05 Appendix A
  (258 entries: 0–127 Juno-106, 128–255 DX7, 256 piano, 257 amyboard).
- Search, filter by bank, favourites, and per-patch tags (stored locally; search matches them too).
- Each patch shows "Disc position": how many M0 clicks from patch 0, since the device selects a
  patch by turning M0 one patch per click.
- A disabled "Send to MD-7" button marked **Needs firmware update** (§9).

## 8. F5: Live monitor

- Lists Web MIDI inputs and auto-selects one whose name contains `MD-7`. The USB name is
  `MD-7 MIDI + HID` and the BLE name is `MD-7 MIDI`; OS naming varies, so the user can pick manually.
- Shows the connection state (connected, disconnected, no MD-7 found) with help text: on the device,
  open the MIDI / USB page and set USB to On (the sound engine restarts), or pair Bluetooth.
- Key bed display: lights the 13 keys for notes 60–72 (other notes reflect octave shifts and are
  shown on an extended strip). Velocity comes from the note-on, cross-checked with the CC1 mirror.
- Shows the detected channel (from the status byte), a rolling message log, and the notes counter.
- Parsing lives in `src/lib/midi/` (pure functions over byte arrays), independent of `webmidi`
  so it can be unit-tested.
- Known limitation, shown in the UI: CC7 from the discs is advertised but not sent by current
  firmware (ref 02 §4). Fixed upstream in [sound engine #2](https://github.com/moriarty486/md7_sound_engine_amy/pull/2); keep the notice until a released
  firmware has it, then show it only for older versions.

## 9. F6: Firmware-gated features (designed in v1, enabled later)

The header doesn't link to these screens for now: they open only by address (`/effects`) or
from the footer (`/settings`). The sound controls are in the Sound design window, opened
from its button in the header; `/sound` opens it over Synth. What each one waits for is in [`plan/gated-tabs.md`](plan/gated-tabs.md).

These screens exist in v1 with their controls disabled and a "Needs firmware update" notice. It
linked to the upstream issue
([moriarty486/md7_sound_engine_amy#1](https://github.com/moriarty486/md7_sound_engine_amy/issues/1))
until that was closed on 2026-12-19.
Each control is defined by data (`src/lib/params/`: id, label key, range, default, display
formatter) so switching it on later only needs a transport.

| Screen            | Parameters (raw 0..127 unless stated)                                                                                            | Firmware needed                              |
| ----------------- | -------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------- |
| Sound (Free Play) | Filter cutoff, resonance, type (LP12/LP24/BP/HP), env amount, key tracking, LFO→filter, vibrato, attack, decay, sustain, release | MIDI input, read-back, per-patch persistence |
| Effects           | Reverb, chorus, echo/delay, EQ                                                                                                   | Board C must implement `PARAM_FX_*`          |
| Patch select      | 0–257 plus slots 258–359                                                                                                         | MIDI input (Program Change/SysEx)            |
| Settings          | MIDI channel, transport, disc control/feature, speaker/headphone/USB volume, LED brightness, dual out                            | MIDI input plus a settings dump              |
| Patterns          | Sequencer (4 tracks) and drum looper                                                                                             | Pattern save/load (SD or SysEx)              |

Display units follow the engine's scaling (ref 04 §3), for example cutoff
`65 × 2^(v × 7.53 / 127)` Hz and attack `v × 2000 / 127` ms.

## 10. Code layout

```
src/lib/card/       load_info.json types, parse, serialise, validate, card I/O adapters (FSA, fallback)
src/lib/wav/        RIFF reader (header and format detection), canonical 16-bit encoder, resampler wrapper
src/lib/patches/    factory patch table
src/lib/midi/       message parsing, MD-7 port detection
src/lib/params/     parameter definitions for the firmware-gated screens
src/hooks/          useCard, useMidiInput, useAudition
src/components/     card/, slots/, kit/, patches/, monitor/, sound/ (gated)
```

### Core types

```ts
type SlotNumber = number // 258..359
const KIT_EMPTY = 65535

interface LoadInfo {
  version: 3
  trim_unit: 'frames'
  kit: (SlotNumber | typeof KIT_EMPTY)[] // length 13, index 0 = C4 … 12 = C5
  slots: SlotRecord[]
}

interface SlotRecord {
  slot: SlotNumber
  file: string // relative to card root, ≤ 95 chars
  start: number // frames, native rate
  end: number // frames, exclusive, 0 = end of file
  sample_rate_hz: number
  channels: 1 | 2
  frames: number
  duration_ms: number
  pitch: { mode: 'original' | 'key-track'; base_note: number; fine_cents: number }
}
```

Parsing is tolerant in the same way as the firmware: optional fields default to 0, non-numeric
`kit` entries are skipped, and the last duplicate wins. Each tolerance produces a validation
issue rather than being silently "fixed".

## 11. Acceptance criteria

1. Opening a card with no `load_info.json`, assigning three WAVs to slots 258–260 and keys C4–D4,
   then saving produces a manifest that matches the firmware's v3 format byte for byte (fixture
   test against the example in ref 06 §6).
2. A 24-bit, 44.1 kHz `WAVE_FORMAT_EXTENSIBLE` stereo file is flagged as an error on open, and
   after import it becomes a 16-bit, format-tag-1, 48 kHz stereo file that passes validation.
3. Every rule in §4.2 has a unit test with a passing and a failing fixture.
4. Clearing a slot that is used by two kit keys sets both keys to 65535.
5. Trim and tuning round-trip: values written by the editor are read back unchanged, and `end = 0`
   is shown as "end of file".
6. **Deferred with the fallback flow.** In Firefox, the whole F1–F3 flow works through the fallback, and the output zip contains only
   the changed files plus the manifest.
7. With an MD-7 connected over USB-MIDI, playing a key lights the matching pad within one frame,
   and the detected channel matches the device's MIDI page. Unit tests cover the parser using
   recorded byte streams.
8. The patch browser lists 258 patches, finds "piano" by search, and keeps favourites across
   reloads.
9. All firmware-gated controls are disabled, announce why (accessible name and description), and
   link to the upstream issue.
10. `npm run check` passes. The e2e journeys cover open card → import → assign → save (with a
    mocked directory handle) in Chromium and Firefox.

## 12. Open questions

1. Does Board A re-open kit banks from `CMD_KIT_GET` at boot, so that an offline-built kit plays
   straight away in Beat & Sampler, or does a key need re-assigning? This needs checking on
   hardware (ref 06 §8).
2. Does Board A pick up new slot names at boot without opening Beat & Sampler first?
3. Should imported files keep their source sample rate when it is already 44.1 kHz, to save
   space, or should everything be normalised to 48 kHz?
4. Which upstream transport for §9: SysEx through Board C, or a serial protocol on Board A?
   Ref 09 compares the two. The tracking issue proposes SysEx so the editor can stay on Web MIDI.
