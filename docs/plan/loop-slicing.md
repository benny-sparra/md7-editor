# Loop slicing: cut a loop into a kit

Status: decided 2026-12-04 (§10), then built. Item 1 of `unblocked-work.md`. No shared type
change and no new package (§7).

## 1. Problem

A drum break or a phrase is one file, and one file plays from one key. To play it from the key
bed, or to re-order its hits in a pattern, it has to be cut at its hits and each piece put on its
own key. Users do this in another app today: slice it, export the pieces, import each one, put
each in a slot and on a key. The editor already has every part of that except the cutting.

Nothing here needs firmware. Each piece is an ordinary 16-bit PCM WAV, and the kit is the `kit`
array in `load_info.json` (ref 06 §5–6).

## 2. What the device allows

From ref 06 §3–6:

- **13 kit keys.** `kit[0..12]` maps notes 60–72 (C4 to high C) to slots. A loop with more than
  13 hits needs a rule (§5.3).
- **102 slots, 258–359.** Each piece takes a slot. Slots are shared with everything else in the
  Set, so there may be fewer free slots than pieces (§6.4).
- **One-shot, streamed.** Kit keys stream from the card, so a piece has no length limit worth
  worrying about (the patch-sampler limit doesn't apply to kit keys). `smpl` and `cue` chunks are
  ignored, so slice markers can't live inside one file the way Renoise or the Octatrack keep them:
  each piece must be its own file.
- **Card file rules.** Path ≤ 95 characters, ≤ 32 visible entries per folder, the first 20
  characters of a name distinct. A 13-piece loop dropped into `samples/` uses 13 of that folder's
  32 entries, so two loops nearly fill it (§6.3).
- **A new file in a slot has default trim and pitch.** Pieces are assigned fresh, so that's what we
  want: each piece is already cut to length, trim 0/0, pitch 60/0.

## 3. What other samplers do

| Sampler                     | How it finds slices                                                                               | Sensitivity                                                       | Pieces                                                                                          | Notes                                                                                     |
| --------------------------- | ------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------- | ----------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| Ableton Simpler, Slice mode | Transient (the same transients Live warps with), Beat (a note division), Region (N equal), Manual | 0–100 %. Lowering it greys out transients and merges their slices | Mapped chromatically from C1. Slices are regions of one sample, not files                       | Double-click adds or removes a marker. The first slice always plays from the start marker |
| Elektron Octatrack          | No transient detection: Create Slice Grid (2–64 even slices), or add slices by hand               | None                                                              | Up to 64 slices per sample, may overlap. Played by slice number                                 | After a grid it asks "Align markers to zero-crosses?"                                     |
| Renoise                     | Auto-slice at detected transients, or the Slice tool by hand                                      | A value: higher gives more markers                                | Slices are aliases mapped to consecutive keys. "Destructively Render Slices" makes real samples | Rendered slices can then be key-mapped freely                                             |
| Akai MPC (Chop Shop)        | Threshold, Regions, BPM, Manual                                                                   | Threshold: higher gives more slices; Min Time sets the shortest   | "New program with new samples" makes one sample per slice, assigned to pads A01 upwards         | More than 16 slices spill to the next pad bank                                            |

What we take from them:

- **Transient detection with one sensitivity control, plus manual edits** (Simpler, Renoise, MPC).
  An even grid (Octatrack, Simpler's Region) is a cheap second mode, but a break with swing doesn't
  fall on a grid, so it's out of v1 (§9).
- **Higher sensitivity means more slices**, and lowering it merges slices rather than moving them
  (Simpler). §4.3 makes that exact: the set of points at a lower sensitivity is always a subset of
  the set at a higher one.
- **A shortest slice** (MPC's Min Time), so a flam or a crackle doesn't make a piece of a few
  milliseconds.
- **Real files, consecutive keys** (Renoise's render, MPC's "new samples", pads in order). The MD-7
  can only play files, so we always render.
- **Zero-crossing snap** (Octatrack's prompt), already built for the editor (`sample-editing.md`
  §10.1).

## 4. Finding the hits (`src/lib/wav/onsets.ts`, WP3's folder)

### 4.1 Detection function: log spectral flux

Onset detection is a detection function computed at a lower rate, then peak picking (Bello et al.,
"A Tutorial on Onset Detection in Music Signals", 2005). For drums the standard function is
**spectral flux**: how much the magnitude spectrum rises from one short frame to the next, summed
over frequency and counting only rises (half-wave rectified). It catches a hi-hat over a held bass
note, which a plain level envelope misses, and log compression of the magnitudes keeps a quiet hat
from vanishing next to a loud kick.

- Mono mix of the card copy (`mixToMono`), in its own frame space, so points line up with the
  waveform and with crops (`sample-editing.md` §4.1).
- Hann window of 1 024 frames, hop 256 (21 ms and 5.3 ms at 48 kHz). A small radix-2 FFT in
  `src/lib/wav/fft.ts`, about 40 lines, so no new package.
- `flux[t] = Σ_k max(0, log(1 + γ|X_t[k]|) − log(1 + γ|X_{t−1}[k]|))`, with γ = 100.

A 10 s loop is about 1 900 FFTs of 1 024 points, a few tens of milliseconds, so it runs on the main
thread when the slicer opens, like the edit operations (`sample-editing.md` §8).

### 4.2 Candidates, once per loop

1. Normalise `flux` to a peak of 1, so sensitivity doesn't depend on how loud the loop is.
2. A **local threshold**: the moving median of `flux` over ±12 hops (about ±64 ms). A hit's
   **salience** is how far it rises above that median. The median tracks a busy passage, so a
   steady shaker doesn't count as hits while a snare over it does.
3. **Candidates** are local maxima over ±3 hops with salience above a small floor (0.02), which
   drops noise in silence.
4. **Shortest slice, 50 ms.** Going from the most salient candidate down, any candidate within
   50 ms of one already kept is dropped. 50 ms is shorter than a sixteenth at 300 BPM, so no real
   hit in a loop is lost, and a flam stays one piece.
5. **Place each candidate on its attack.** The flux peak only says which 5 ms hop the hit is in.
   Within a window around it, take a 32-frame energy envelope, find its peak, and walk back to the
   first block below 10 % of that peak. The point goes there, so the piece keeps its attack. With
   snap on (§5.2), it then moves to the nearest zero crossing.

This gives `findOnsets(channels, rate): Onset[]`, each `{ frame, salience }`, sorted by frame.

### 4.3 Sensitivity, every time the slider moves

`pickOnsets(onsets, sensitivity)` keeps the candidates whose salience is above a level that falls as
sensitivity (0–100, default 50) rises. Because the 50 ms rule ran in §4.2 and not here, the points
at one sensitivity are always a subset of the points at a higher one: raising sensitivity only
adds points and lowering it only merges pieces, as Simpler's greying-out does. It's a filter over a
short sorted list, so the slider is instant.

### 4.4 Testing on generated fixtures

`src/test/fixtures/drums.ts` already synthesises drum voices and a two-bar breakbeat
(`breakbeat()`), seeded so they are byte-identical every run. A new helper there,
`drumHits(hits, rate, options)`, places voices at known frames with known levels, an optional noise
floor and an optional held tone. Tests in `onsets.test.ts`:

- **Found where they are.** Every hit of a kick–snare–hat pattern is found within 2 ms of where
  it was placed, at 48 kHz and at 44.1 kHz, mono and stereo.
- **The breakbeat.** At the default sensitivity, the kicks and snares of `breakbeat()` are all
  found, and nothing is found between hits that isn't a hit.
- **Sensitivity is nested.** For every pair of sensitivities `a < b`, `pickOnsets(a)` ⊆
  `pickOnsets(b)`, and a −24 dB hat is found at high sensitivity but not at low.
- **No false hits.** Silence, a noise floor alone and a held sine give no points. A hit over a held
  bass tone is still found.
- **Shortest slice.** Two hits 20 ms apart give one point; 80 ms apart give two.
- **The attack stays whole.** A point never lands after the first frame of its hit's attack.
- Edge cases: a hit at frame 0, a hit in the last 50 ms, a loop shorter than one window.

`fft.ts` gets its own test against a direct DFT on random input.

## 5. Slice points

### 5.1 The model

A slicing is the loop plus a sorted list of **points**, each the first frame of a piece. A piece
runs to the next point, and the last to the end of the loop, so the pieces cover the loop with no
gaps. Points come from detection, then the user adds, moves and removes them. Changing sensitivity
re-runs §4.3 and replaces the points, which the status line says (and which only matters once the
user has edited them, §6.2).

The first point is the first hit, not frame 0, so the first key doesn't play a gap of lead-in
before its hit. When there's no hit near the start, the user can move the first point to 0 to keep
the lead-in. Audio before the first point isn't in any piece; the waveform shades it.

Library code in `src/lib/wav/slice.ts`, all pure and returning codes:

```ts
pieceRanges(points: readonly number[], frames: number): FrameRange[]
addPoint(points, frame, frames): number[] | SliceIssueCode   // 'slice.too-close', 'slice.too-many'
movePoint(points, index, frame, frames): number[]             // clamped between its neighbours ± 50 ms
removePoint(points, index): number[]
```

### 5.2 Zero-crossing snap

On by default, unlike the edit tab, since every piece starts and ends on a cut: a point that isn't
on a zero crossing clicks at the start of one piece and the end of another. It uses
`snapToZeroCrossing` from `edit.ts` as is, on the mono mix, when a point is detected, added or
moved. The point's value text says where it landed (`sample-editing.md` §10.1). Same toggle and
the same remembered setting as the edit tab.

### 5.3 More than 13 hits

The kit has 13 keys, so a slicing has at most 13 pieces. **Recommended:** when the detected points
at the chosen sensitivity are more than 13, keep the 13 most salient and say so ("Found 21 hits;
kept the 13 strongest"). Since points are nested by salience (§4.3), that is the same as lowering
the sensitivity only as far as needed, and the dropped hits stay inside the piece before them, so
the loop still plays whole from C4 upwards. Adding a 14th point by hand is refused with
`'slice.too-many'`, and the Add control says why.

Alternatives in §10.1.

## 6. Making the kit

### 6.1 Each piece is a Library sample

Rendering a piece is a crop of the loop's card copy, so its values are exact and saving needs no
dither (`needsDither` is false for crop). Each piece is added with `SampleLibrary.add` as an
edited sample (`sample-editing.md` §7, §10.4):

```ts
{
  name: 'BREAK_96-03',
  original: <the loop's MD-7 copy>,
  md7: <the crop>,
  derivedFrom: { name: 'BREAK_96', edits: [{ kind: 'crop', range: { start, end } }] },
}
```

So a piece shows "Made from BREAK_96" in the Library, and opening it in Edit audio starts from the
whole loop with the crop in the history: undoing the crop gets the loop back, to re-cut that one
piece longer. If the loop is itself an edit, the piece's original is the loop's original and its
edits are the loop's edits plus the crop, so nothing is rendered twice.

The cost is storage: each piece keeps a copy of the whole loop as its original, so a 1 MB loop cut
into 13 pieces stores about 14 MB. §10.2 has the alternatives.

### 6.2 Names

`sliceName(loopName, index)` in `card-file-name.ts`: the loop's sanitised stem cut to 13
characters, then `-01` to `-13` by key order (C4 is `-01`). The suffix sits inside the 16
characters before `.wav`, so all 13 differ in the first 20 characters the device shows. The
Library name and the card file stem are the same, so a piece reads the same in both. Note names
(`-C4`, `-Cs4`) were considered, but `#` isn't allowed on the card and keys can be reassigned later,
so numbers stay true.

### 6.3 Where pieces go on the card

**Recommended:** a folder per loop, `samples/<stem>/`, named by `sanitiseStem` like any file and
made unique the same way. It keeps a loop's pieces together on the card, and keeps `samples/` well
under the 32-entry limit. `assignSample` already takes a folder.

### 6.4 Slots and keys: `placeOnKit`

The helper the batch import work leaves to this one: put a list of Library samples into free slots
and onto consecutive kit keys.

```ts
// src/hooks/use-place-on-kit.ts
placeOnKit(sampleIds: readonly string[], options?: { firstKey?: number; folder?: string })
  : Promise<{ placed: { sampleId: string; slot: SlotNumber; key: number }[] } | PlaceIssueCode>
```

- **All or nothing.** It checks first that there are enough free slots (lowest numbers first, as
  Add all does) and enough keys from `firstKey` (default 0, C4) to the top. If not, it places
  nothing and returns `'kit.not-enough-slots'` or `'kit.not-enough-keys'`. The slicer disables Make
  kit with that reason as its description.
- **Keys from C4 upwards**, one per sample, replacing what those keys held. **Recommended:** keys
  above the last piece are left as they were (§10.3). Slots the replaced keys pointed at stay in
  the slot list; the key just stops playing them.
- Each step is a Set edit (`assignSample`, then `setKitKey`), so it shares the Set's autosave, undo
  and validation, and Apply to card copies the files.

It's a hook rather than a `src/lib/` function because `assignSample` reads the Library and binds
paths in the Set. The pure part (which slots, which keys, or why not) is `planKitPlacement` in
`src/lib/card/model.ts` with its own tests.

## 7. Shared types (WP0)

None, with §10.2 decided as recommended:

- `FrameRange`, `EditOp` (with `crop`) and `LibrarySample.derivedFrom` exist.
- New codes (`SliceIssueCode`, `PlaceIssueCode`) are local to their modules, like
  `EditIssueCode`.
- `src/test/fixtures/drums.ts` gains `drumHits` (a test fixture, not a shared type).

§10.2's option C would change `LibrarySample` (WP0).

No new packages: the FFT is hand-written (§4.1).

## 8. Interface

**Where:** the Library. The picked sample gets **Slice into kit…** beside Remove, which opens the
slicer as a native modal `<dialog>`. A loop just imported is already the picked sample (the
Library picks the newest import), so "freshly imported" needs no other way in. Without an active
Set the button is disabled, and its description says so (as Put in slot does).

The dialog, top to bottom:

- **Title** "Slice _BREAK_96_ into a kit", and × to close. Escape closes too. The footer holds only
  **Make kit** (no Cancel, per the app's dialogs).
- **Sensitivity**, a native range input 0–100 with the value as text, and the snap toggle.
- **Waveform** with the points as markers and the pieces numbered. Lead-in before the first point
  is shaded. Pointer: drag a marker to move it, double-click empty waveform to add a point,
  double-click a marker to remove it (Simpler's gestures). Clicking a piece chooses it.
- **Pieces**: a radio group, one tab stop, arrow keys, `Home` and `End` (AGENTS.md), one row per
  piece: number, the key it will go on (C4, C♯4 …) and its length. Choosing a piece plays it.
- **The chosen piece's start**: one `role="slider"` for the chosen piece's point, with the trim
  marker's keys (arrows fine, Page Up/Down coarse, Shift × 10, Home/End to its neighbours). So the
  whole set of markers is two tab stops: the pieces list picks which, the slider moves it.
- **Split** (adds a point in the middle of the chosen piece, at its loudest attack if it has one)
  and **Join with previous** (removes the chosen piece's point). Each disabled control says why:
  13 pieces already, the first piece has no previous, a piece too short to split.
- **Play piece** and **Play all** through `playBytes`, with the playhead.
- **Status** (`role="status"`): "Found 9 hits · 9 pieces on C4–G♯4", updated as sensitivity and
  points change, and "Kept the 13 strongest of 21 hits" when §5.3 applies. Errors are
  `role="alert"`.
- **Make kit**: renders, adds to the Library, places on the kit, closes, and the Library's toast
  says "Made 9 samples on keys C4–G♯4." Its description says which keys it replaces and how many
  free slots it needs.

Accessibility: the dialog's rendered state goes in `accessibility.a11y.test.tsx`; a rendered test
covers names, the pieces list's keyboard route, moving a point by keyboard, and the disabled
descriptions. Markers and piece shading use the selection tokens the edit tab already pairs in
`colour-contrast.test.ts`; a new pairing is added only if a token lands on a new surface. Motion
follows `reduced-motion.test.ts`. `ACCESSIBILITY.md` gets a line on slicing by keyboard.

## 9. Out of scope for v1

- Even grid and beat slicing (Octatrack, Simpler's Beat and Region). Easy to add as a second way to
  make points, since everything after §4 takes a list of points.
- More than 13 pieces, or pieces on keys other than C4 upwards.
- Slicing from a slot (Edit audio). The Library is the one way in.
- Time-stretching pieces to a tempo, and a pattern that replays the loop (the Patterns screen is
  gated on firmware).

## 10. Decisions (2026-12-04)

Each was decided as recommended.

1. **More than 13 hits: keep the 13 most salient** (§5.3). The alternatives were the first 13 in
   time (the 13th piece running to the end), or up to 32 pieces with only the first 13 on keys.
2. **A piece is an edited sample: a crop, with the whole loop as its original** (§6.1).
   Re-editable, with no shared type change, at the cost of each piece storing the loop. The
   alternatives were a plain sample (smallest, no "Made from", no re-cutting) or a `parentId` in
   `derivedFrom` so pieces share the loop's stored audio (a WP0 change, left as a follow-up if the
   storage cost shows up in practice).
3. **Keys above the last piece are left as they were** (§6.4), rather than cleared.
4. **One card folder per loop, `samples/<stem>/`** (§6.3), rather than `samples/`.

Sources:
[Bello et al., A Tutorial on Onset Detection in Music Signals](https://www.cs.bu.edu/fac/snyder/cs583/Literature%20and%20Resources/bello_onset_tutorial.pdf),
[aubioonset: threshold and minimum inter-onset interval](https://dyn.manpages.debian.org/trixie/aubio-tools/aubioonset.1.en.html),
[MusicRadar: chopping beats with Simpler's Slice mode](https://musicradar.com/tuition/tech/how-to-chop-beats-with-ableton-simplers-new-slice-mode-632939),
[Sound On Sound: Simpler sensitivity and slices from C1](https://www.soundonsound.com/techniques/keep-it-simple),
[Loopmasters: Simpler Slice by Transient, Region, Manual](https://loopmasters.com/articles/4565-Working-with-Samples-in-Ableton-Live-s-Simpler),
[Octatrack manual: Slice menu](https://www.manualsdir.com/manuals/657165/elektron-octatrack.html?page=110),
[Octatrack manual: Create slice grid, zero crossings](https://www.manualsdir.com/manuals/657165/elektron-octatrack.html?page=111),
[Renoise: Waveform editor, auto-slice and slice markers](https://tutorials.renoise.com/wiki/Waveform),
[Renoise: slice markers explained](https://renoise.com/node/720),
[Renoise forum: Destructively Render Slices](https://forum.renoise.com/t/beatslicing-freeze-slices-to-samples/31557/3),
[Akai MPC manual: Chop mode](https://www.manualslib.com/manual/724425/Akai-Mpc.html?page=77),
[Akai MPC5000 manual: Chop Shop, new program on pads A01 upwards](https://www.manualslib.com/manual/1028640/Akai-Mpc5000.html?page=126),
[Akai Force manual: threshold and minimum slice length](https://www.manualslib.com/manual/1573562/Akai-Force.html?page=184).
