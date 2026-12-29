# Sample editing: destructive audio edits in the browser

Status: built 2026-12-03 (WP0 change, E1–E3); open questions decided the same day (§10). It
adds one field to a WP0 type (§7), so that change lands first.

## 1. Problem

The slot editor already trims and tunes, but only as settings in `load_info.json`: the WAV on the
card never changes (ref 06 §6). Users also want to change the audio itself: cut out a section,
fade a tail, reverse a cymbal, raise a quiet hit. The device can't do any of this, and preparing
the file in another app means leaving the editor.

Nothing here needs firmware. The device plays any 16-bit PCM WAV with format tag 1, and every edit
below produces one.

## 2. What the device allows, and what that rules out

From ref 06 §5–6:

- **One-shot only.** `smpl` and `cue` chunks are ignored, so there is no loop editor. Loop points
  would do nothing on the hardware.
- **16-bit PCM, tag 1.** `encodeMd7Wav` already writes the canonical form. Extensible headers pass
  the slot probe but play silent on released firmware (16-bit PCM extensible plays since
  [sound engine #2](https://github.com/moriarty486/md7_sound_engine_amy/pull/2), unreleased), so edited files must never be written any other way.
- **Patch sampler limit.** A slot longer than `LIMITS.patchSamplerMaxFrames` (524 288 frames)
  after trim only works streamed. Edits that lengthen a sample can't exist in v1 (§3), but an edit
  can still change the trimmed length, so the warning the trim editor shows must update live.
- **A new file name resets trim and pitch.** `CMD_SLOT_SET` with a different file sets trim to 0/0
  and pitch to defaults. Saving an edit points the slot at a new file (§5), so the editor must
  carry pitch over and recompute trim itself (§4.3).
- **Card file rules.** Path ≤ 95 characters, ≤ 32 visible entries per folder, first 20 characters
  of the name distinct. `cardFileName` (`src/lib/device/card-file-name.ts`) already enforces
  these for imports. Edits reuse it.

## 3. Operations (v1)

Every operation works on a **range** (start inclusive, end exclusive, in frames of the card copy),
or on the whole file when nothing is selected.

| Operation     | Range    | Length | Notes                                                              |
| ------------- | -------- | ------ | ------------------------------------------------------------------ |
| Crop          | required | −      | Keep only the range. The tab opens with the trim pre-selected (§6) |
| Delete        | required | −      | Remove the range and join the two sides                            |
| Silence       | required | =      | Zero the range                                                     |
| Gain          | optional | =      | ±dB, clipped to full scale. The UI shows when it would clip        |
| Normalise     | optional | =      | Peak to a target dBFS. `normalisePeak` already exists              |
| Fade in / out | required | =      | Linear or equal-power curve                                        |
| Reverse       | optional | =      |                                                                    |
| Remove DC     | none     | =      | Subtract the mean per channel                                      |
| Convert mono  | none     | =      | `mixToMono` already exists                                         |

Out of scope for v1: loops (§2), time-stretch and pitch-shift (tuning already covers pitch
non-destructively), EQ and effects, recording (built since, [recording.md](recording.md)), and
pasting audio from another sample.

## 4. Model

### 4.1 Edits are a recipe over the card copy

A draft is the **source** (the card copy's 16-bit PCM, decoded to planar `Float32Array`s, which
is lossless) plus an **ordered list of operations**. Rendering applies the list in order.
Saving dithers to 16 bits **once** (TPDF, as conversion already does) and encodes with
`encodeMd7Wav`.

Why a recipe rather than a stack of rendered buffers:

- **Undo is cheap in memory.** Undo pops an operation, and redo pushes it back. The last render is
  cached, so most changes only apply the newest operation to it. Only undo re-renders from the
  source.
- **No generation loss.** Re-editing a saved edit starts from its parent's audio and the stored
  recipe (§5), not from the already-dithered result.
- **Easy to test.** Each operation is a pure function. A recipe is plain data.

Frames are in the card copy's frame space, which is also the space trim uses, so the waveform,
trim markers and selections all agree. The original import (which may be 44.1 kHz or 24-bit) isn't
used. Editing it would mean resampling every position.

### 4.2 Library code (`src/lib/wav/edit.ts`, WP3's folder)

```ts
type FrameRange = { start: number; end: number }

type EditOp =
  | { kind: 'crop'; range: FrameRange }
  | { kind: 'delete'; range: FrameRange }
  | { kind: 'silence'; range: FrameRange }
  | { kind: 'gain'; range?: FrameRange; db: number }
  | { kind: 'normalise'; range?: FrameRange; peakDb: number }
  | { kind: 'fade'; range: FrameRange; direction: 'in' | 'out'; curve: 'linear' | 'equal-power' }
  | { kind: 'reverse'; range?: FrameRange }
  | { kind: 'dc' }
  | { kind: 'mono' }

applyEdit(channels: Float32Array[], op: EditOp): Float32Array[]
renderEdits(source: Float32Array[], ops: readonly EditOp[]): Float32Array[]
checkEdit(frames: number, op: EditOp): EditIssueCode | null // e.g. 'edit.range-empty'
mapTrim(op: EditOp, frames: number, trim: FrameRange): FrameRange
snapToZeroCrossing(channels: Float32Array[], frame: number): number
```

`EditOp` and `FrameRange` are shared types, so they go in `src/lib/wav/types.ts` (WP0, §7). The
functions return codes, never sentences. A result with no frames left is `'edit.empty'`, which
blocks saving.

### 4.3 Trim and pitch survive an edit

Pitch is copied unchanged. Trim is carried through each operation by `mapTrim`:

| Operation              | New trim                                                          |
| ---------------------- | ----------------------------------------------------------------- |
| Same-length operations | Unchanged                                                         |
| Reverse (whole file)   | Mirrored: `[frames − end, frames − start)`                        |
| Reverse (range)        | Unchanged                                                         |
| Delete                 | Boundaries after the range move left by its length; inside, clamp |
| Crop                   | Intersected with the range and shifted to start at 0              |
| Crop to the trim range | 0/0 (the whole new file), which the intersect rule already gives  |

The stored `end` of 0 means end of file, so `mapTrim` works on the expanded value and folds it
back to 0 when it equals the new length. If the trim ends up empty, it resets to 0/0 and the save
summary says so.

## 5. Saving: always a new file

Saving never overwrites a WAV. Other slots, other Sets, and the device itself (kit changes made on
the hardware) may use the old file, and the editor can't always know that (sets.md §6).

**Today (card folder):**

1. Render, dither and encode.
2. Add the result to the Library as a new entry, with `derivedFrom` (§7). Its original is the
   unedited source audio, so the edit can be reopened with its history.
3. Write it next to the old file, named by `cardFileName` from the old name plus `-edit`. The
   suffix must fit inside the first 20 characters, so the base name is shortened, not the suffix.
4. Point the slot at it with the pitch kept and the trim from `mapTrim`. This needs a new slot
   action (`swapAudio`, below) because `replace` resets both, as the device does.
5. Leave the old file on the card. Removing unused files is a separate action the user confirms.

If other slots use the same file, the save dialog offers to point them at the edit too, each
with its own trim mapped. The default is this slot only.

**With Sets:** the same, except step 3 waits for the next sync. This is the copy-on-write rule in
sets.md §3: Sets that used the old audio keep it.

**Re-editing.** Opening the editor hashes the slot's file. A Library entry with that id and a
`derivedFrom` is an earlier edit: the editor opens its original with the stored edits already in
the list, so the user can undo past the earlier save. This works whether or not the source ever
came through the Library (a mic take, a file copied onto the card). If the entry is gone, or its
edits no longer give audio of the file's length, the editor opens the file as it is. If the user
undoes past the saved edits and saves, the slot's trim can't be carried over and resets to 0/0.

New hook surface (`src/hooks/`):

- `useSampleEdit(card, record, slotActions)`: source loading, the draft recipe, undo/redo, the
  cached render, and `save(slots)`.
- `SlotsActions.swapAudio(slot, path, wav, trim)`: assigns a written file and keeps pitch.
- Saving skips dither when every edit only cuts, moves or silences audio (`needsDither`), so the
  untouched audio keeps its exact values.

## 6. Interface

The slot panel gets two tabs: **Trim and tune** (today's editor) and **Edit audio**. Keeping them
apart makes clear which changes are settings and which change the file.

Edit audio:

- **Waveform with a selection.** Two handles, built like the trim markers: `role="slider"`, the
  same keys (arrows fine, Page Up/Down coarse, Home/End, Shift ×10), with names and value text from
  the locale. Pointer drag on the waveform selects a range. Trim markers show as a thin outline so
  the user can see where the trim will land.
- **Trim pre-selected.** Opening the tab with a trim set (not 0/0) selects the trim range, so
  cropping to the trim is one action: Crop. There is no separate "Crop to trim" control (§10).
- **Snap to zero crossings.** A toggle beside the toolbar, off by default and remembered per
  editor. When on, each selection handle moves to the nearest frame where the mono mix changes
  sign, as it is placed. The handle's value text shows where it landed, so nothing moves later
  without the user seeing it. `snapToZeroCrossing(channels, frame)` goes in `edit.ts`.
- **Toolbar.** `role="toolbar"`, one tab stop, arrow keys between buttons (AGENTS.md). An
  operation that needs a range is disabled until there is one, and its accessible description says
  so. Gain, normalise and fade open a small `popover` with their one or two fields.
- **Undo and redo.** Buttons plus Ctrl/Cmd+Z and Shift+Ctrl/Cmd+Z while focus is inside the
  editor.
- **Recipe list.** The operations applied so far, in a plain list, so a screen reader user can
  check the state without the waveform.
- **Audition** plays the current render. The render is encoded to WAV bytes and passed to the
  existing audition path, so no new audio code is needed.
- **Save** (always to a new file next to the original) and **Discard**. Leaving with an unsaved draft opens a native `<dialog>` to
  confirm.
- **Status.** Each operation announces its result through `role="status"` (for example "Faded out
  the last 120 ms"). Clipping and the patch-sampler limit are shown as notices. Errors use
  `role="alert"`.

Motion and contrast follow AGENTS.md: the selection fill and handles use theme tokens at 3:1 on
the waveform surface, and their pairing is added to `src/test/colour-contrast.test.ts`.

## 7. Shared type changes (WP0)

- `src/lib/wav/types.ts`: add `FrameRange` and `EditOp`.
- `src/lib/workspace/types.ts`: add to `LibrarySample`

  ```ts
  /** Set when this sample was made by editing other audio. */
  derivedFrom?: { name: string; edits: EditOp[] }
  ```

  and accept it in `SampleLibrary.add`. Decided 2026-12-03: an edited sample's original is the
  unedited source audio, and its MD-7 copy is the result, so `readOriginal` plus `edits` rebuilds
  it with no loss. This doubles its storage, the cost sets.md §8 already raises. Since several
  edits of one source share an original, an edited sample's id is the hash of its MD-7 copy, which
  is also how the editor finds it from the card file. `name` is the source's name, for "Made
  from".

## 8. Size and performance

A 60 s stereo sample at 48 kHz is 5.8 M floats (23 MB). One cached render plus the source is
about twice that, which is fine. Operations are single passes and run in milliseconds at this
size, so v1 runs them on the main thread.

Long streamed kit samples (several minutes) are the risk. Above about 10 minutes of audio, the
editor shows a notice and still works, and moving `renderEdits` to a worker is the follow-up if it
proves slow. The recipe is plain data, so it can be sent to a worker unchanged.

## 9. Work packages

| Package           | Owns                                                                     | Depends on | Size |
| ----------------- | ------------------------------------------------------------------------ | ---------- | ---- |
| WP0 change        | §7 types                                                                 | —          | S    |
| E1 Edit library   | `src/lib/wav/edit.ts` and tests                                          | WP0 change | S    |
| E2 Edit hooks     | `useSampleEdit`, `swapAudio`, Library `derivedFrom`                      | E1         | M    |
| E3 Edit interface | `src/components/samples/`, locales, a11y and e2e tests, ACCESSIBILITY.md | E2         | M    |

Tests:

- **E1:** each operation on small synthetic arrays, including stereo and empty or edge ranges.
  `mapTrim` for every row in §4.3, including the `end = 0` case. Render then encode round-trips to
  a canonical WAV (`isCanonicalMd7Wav`).
- **E2:** with `MemoryCardStore` and the card fixtures: saving writes a new file with a valid
  name, the slot keeps its pitch, the trim is mapped, the old file is untouched, and other slots
  are untouched unless chosen.
- **E3:** rendered tests for the toolbar's keyboard route, the selection sliders and the disabled
  descriptions. An edit-audio state in `src/test/accessibility.a11y.test.tsx`. A Playwright journey
  using `seedCard`: select a range, fade out, undo, reverse, save, then check the new file and the
  manifest record.

## 10. Decisions (2026-12-03)

These were open questions. Each follows what other sample editors do (sources below).

1. **Clicks at a join: snap to zero crossings, as an optional toggle. No automatic crossfade.**
   Sample editors snap the selection: Simpler's Snap, Renoise's "0 Crossing" snap mode, Logic's
   "Snap Edits to Zero Crossings" and Audacity's Select > At Zero Crossings (Z). Automatic short
   fades belong to DAW clip editing, not sample editors. Snapping when a handle is placed (§6)
   answers the worry that it moves the selection: the user sees where it lands. Stereo files snap
   on the mono mix. Simpler's Sampler uses the left channel and says a small crossfade may still
   be needed, so a stereo join can still click. The fade operation covers that.
2. **Normalise (and gain, reverse): the selection if there is one, otherwise the whole file. Never
   the trim range implicitly.** Octatrack's NORMALIZE SELECTION, Logic's Sample Editor and Edison
   all act on the selection. Edison processes the whole sample when nothing is selected. The trim
   range only becomes the selection when the tab opens (decision 3), so the user can see it is
   selected.
3. **"Crop to trim" lives in Edit audio, as plain Crop with the trim pre-selected.** This is the
   Octatrack's approach, the closest match to the MD-7, with non-destructive trim and a separate
   destructive editor. Going from TRIM to EDIT pre-selects the trim section, and CROP TO SELECTION
   resets the trim. Simpler's Crop is likewise a command on the waveform and writes a new file.
   The Trim and tune tab stays settings-only.
4. **Edited samples are ordinary Library entries.** Simpler's Crop writes a new file into
   `Samples/Processed/Crop`, and hardware samplers save an edit as a new sample. None group it
   under the original. The entry is named from the parent with `-edit` (§5). Its detail view shows
   a "Made from _kick_" line from `derivedFrom.name`. It doesn't link to the parent: the source
   may never have been in the Library, and the edit keeps its own copy of it.

Sources:
[Audacity: At Zero Crossings](https://manual.audacityteam.org/man/select_menu_at_zero_crossings.html),
[Logic: Snap edits to zero crossings](https://help.apple.com/logicpro/mac/10.1/en.lproj/lgcp76a73399.html),
[Logic Sample Editor: editing applies to the selection](https://help.apple.com/logicpro/mac/9.1.6/en/logicpro/usermanual/chapter_17_section_5.html),
[Renoise forum: snap to zero](https://forum.renoise.com/t/can-someone-explain-to-me-what-snap-to-zero-does/18026),
[Loopmasters: Simpler Snap and Crop](https://loopmasters.com/articles/4565-Working-with-Samples-in-Ableton-Live-s-Simpler),
[Ableton: committing audio, Processed folder](https://help.ableton.com/hc/en-us/articles/22998838817820),
[Octatrack manual: audio editor EDIT page](https://www.manualsdir.com/manuals/657165/elektron-octatrack.html?page=112),
[Edison 4 manual](https://www.image-line.com/fl-studio-learning/fl-studio-online-manual/html/plugins/Edison_4.htm),
[Edison Clean Up: whole sample with no selection](https://www.image-line.com/fl-studio-learning/fl-studio-online-manual/html/plugins/editortool_clean.htm).
