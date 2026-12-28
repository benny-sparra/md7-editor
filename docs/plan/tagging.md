# Tags: finding samples and building kits from them

Status: phase 1 built, 2026-12-04; phase 2 built, 2026-12-06 (§12); phase 1a built, 2026-12-07
(§4.1); phase 2b built, 2026-12-09 (§13), except showing sound suggestions, which waits for the
accuracy test on real drums; phase 3 built, 2026-12-09 (§14). Follows batch import (PR #54, [batch-import.md](batch-import.md)),
which made tags visible. Nothing here needs the device or new firmware. All ten decisions (§11) were
taken as recommended on 2026-12-04. Suggestions from sound (§5.1, phase 2b) added the same day. Tags
in the slots and the tag menu (§4.1–4.2, phase 1a) added 2026-12-05.

## 1. Problem

Batch import gave the Library tags: every import is tagged with its folders, the Library filters
by a tag, the search box matches tags, and bulk actions add and remove them. That helps to find a
sample, but tags stop there. Nothing uses them to build a kit, and they'll get messy fast: folder
names from sample packs vary (`808`, `TR-808`, `tr808`), and tags compare with case, so `Kick` and
`kick` are two tags.

This plan turns tags into a way to build kits: tidy them, add a small fixed set of **roles** (kick,
snare, hat…), and fill the 13 kit keys from a tag and a layout.

## 2. What exists

| Piece              | Where                                                          | Today                                                                             |
| ------------------ | -------------------------------------------------------------- | --------------------------------------------------------------------------------- |
| Sample tags        | `LibrarySample.tags`, `SampleLibrary.update`                   | Free text, trimmed and de-duplicated by `normaliseTags`, compared with case       |
| Tag index          | `src/lib/workspace/db.ts`                                      | `samples.tag`, multi-entry on tags **as spelled**, so one tag is a cheap lookup   |
| Query              | `SampleQuery` (`text`, `tag`), `matchesQuery`                  | One tag at a time; text matches name, file name and tags                          |
| Folder tags        | `folderTags` in `src/lib/workspace/sample-bundle.ts`           | Every folder in the path, skipping `__MACOSX` and dot folders                     |
| Library UI         | `src/components/samples/library-panel.tsx`                     | Tag select beside the search, tags listed per row, bulk tag and untag             |
| Placing on the kit | `usePlaceOnKit`, `planKitPlacement` in `src/lib/card/model.ts` | Samples into the lowest free slots and onto **consecutive** keys from a first key |
| Kit screen crates  | `src/components/kit/kit-screen.tsx`                            | All, Favourites, Unused, over the Set's slots (not the Library)                   |
| Favourites         | `SampleFavouriteStore`                                         | Separate from tags, keyed by lower-cased **card path**, not by Library sample     |
| Slices             | `useLoopSlicer`                                                | Pieces get no tags                                                                |

A Set maps each card path to a Library sample (`SetRecord.files`), so a slot on the Kit screen can
be traced to its sample and that sample's tags.

## 3. Four kinds of label

Keeping these apart is the main design choice:

| Kind          | Example                      | Who sets it                            | Stored?                                |
| ------------- | ---------------------------- | -------------------------------------- | -------------------------------------- |
| **Tag**       | `808`, `Vintage`, `My break` | The user, or the folder on import      | Yes, free text                         |
| **Role**      | kick, snare, closed hat      | Suggested from the name, user confirms | Yes, one per sample, from a fixed list |
| **Facet**     | one-shot, stereo, sliced     | Measured                               | No, computed when listed               |
| **Favourite** | ★                            | The user                               | Yes, separate store                    |

Roles are a fixed list so a kit layout can rely on them; tags can't, because their names are the
user's. Facets are always right and would only clutter the tag list if stored.

## 4. A. Tidy tags and search with several

**Built** in phase 1 (2026-12-04), as described here.

**Several tags at once.** The tag select becomes a set of chips: pick several tags to require all
of them (`808` and `kick`), and mark one to exclude (`not loop`). As built, after
[tagging-comparison.md](tagging-comparison.md) §4: a click requires a tag and a separate − button
excludes it; counts follow the other filters (`facetTags`) and a chip that would leave nothing is
dimmed; the 12 most used tags are chips and More tags… holds the rest; the New tag field
autocompletes; and a sample's tags are chips with remove buttons. The query changes from one `tag`
to lists (§9). The database looks up the first required tag through the index and filters the
rest in memory, as `list` already filters text.

**Case.** Compare tags without case and keep the first spelling seen, so `Kick` added to a sample
tagged `kick` changes nothing. `normaliseTags` folds with `toLocaleLowerCase('en')` (`tagKey`).
Bulk tagging and import also take the spelling the Library already uses for a tag.

**The index.** The old `tag` index matched tags as spelled, so it couldn't find `Kick` from `kick`.
Each stored record now also keeps its tags without case (`tagKeys`, a `db.ts` field, not part of
`LibrarySample`) under a multi-entry `tagKey` index. Migration v5 adds them to every sample,
replaces the `tag` index, and drops tags on one sample that differ only in case, keeping the first.
Spellings on different samples are left alone: they count as one tag, shown under the most used
spelling, and a rename in the tag manager sets one spelling everywhere.

**Tag manager.** A dialog listing every tag with how many samples carry it, to:

- **rename** a tag on every sample,
- **merge** one tag into another (rename onto an existing tag),
- **delete** a tag from every sample,
- see **likely duplicates**: tags that match once case, spaces and punctuation are removed
  (`TR-808` and `tr808`), offered as merges, never made automatically.

These run through `SampleLibrary.update` per sample, so no interface change is needed;
`useTagManager` runs them and the dialog reports progress with `role="status"`. The rules (counts,
likely duplicates, renaming onto a tag a sample has) are in `src/lib/workspace/tags.ts`.

**Slices inherit tags.** A piece from the loop slicer gets the loop's tags plus the loop's name as
a tag, so a sliced break stays together and can be filtered back out.

**Typed filters (optional).** `tag:808 kick` in the search box sets the tag and the text. Useful for
keyboard users but easy to get wrong; not built (decision 4).

### 4.1 Adding tags: one Tags… control everywhere

**Built** in phase 1a (2026-12-07), as described here. Revised 2026-12-07, after phase 2: finding
samples by tag worked, but adding tags didn't. With no tags yet the Library showed no sign of them;
one sample's tags were changed from a field far down its detail pane; bulk tagging only appeared
once rows were ticked; the import's tag field had to be filled in before the drop, with a
placeholder that looked like a value; and the Slots tab and Kit screen had no way to tag at all.
Each place also used its own words.

Phase 1a replaces those with one control, **Tags…**, which opens the same tag picker wherever a
sample is shown:

- **The tag picker.** A field at the top, labelled **New tag**, filters the list of every tag in
  the Library as you type. Each tag has a tick box: ticked when every target carries it, mixed
  (`indeterminate`) when some do, clear when none do; ticking puts it on them all, clearing takes
  it off. When the typed text is no tag yet, the picker offers **Add tag "_text_"**, and `Enter`
  does the same; when it names a tag, `Enter` ticks that one. Tags are in name order, the most used
  first once there are more than twenty (decision 15). The rules (which tags show, in what order,
  and each tag's all, some or none) are `tagStates` in `src/lib/workspace/tags.ts`.
- **As a popover** (a native `popover`, anchored to its button) where the samples are in view:
  each Library row, the detail pane, the bar for ticked samples, and the import tray.
- **Its own Tags tab** in a slot's edit area on the Samples screen, with a field and chips only.
- **As a dialog** (the shared `Dialog`) from a menu: a slot's menu on the Slots tab and a key's
  menu on the Kit screen. It edits the Library sample behind the slot or key, so every Set using it
  sees the change. A slot whose file isn't in the Library (put there from the card, or a Set made
  before the Library) disables the item and says why in its description.

Where it shows:

| Where                   | What changes                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Library rows            | The tags as chips under the name, and a **Tags…** button that shows on hover and on the picked row. Only the picked row's button is a tab stop.                                                                                                                                                                                                                                                                                                                           |
| Library, no tags yet    | Where the tag chips would be: "No tags yet. Tag samples to find them quickly and fill kits from them", with a **Tags…** button for the ticked samples, or the picked one.                                                                                                                                                                                                                                                                                                 |
| Detail pane             | The chips keep their remove buttons; **Tags…** replaces the Add tag field.                                                                                                                                                                                                                                                                                                                                                                                                |
| Ticked samples          | The bar's Tags button becomes **Tags…**, the same picker.                                                                                                                                                                                                                                                                                                                                                                                                                 |
| Import tray             | Once files are in, **Tag these _n_…** tags everything the tray imported, and each file's line shows its current tags.                                                                                                                                                                                                                                                                                                                                                     |
| Import options          | The field before the drop stays, for a folder that's all one kind, renamed **Tag every file in this import** with an example in its hint, not a placeholder.                                                                                                                                                                                                                                                                                                              |
| Slot menu, kit key menu | **Tags…** opens the picker as a dialog for the sample behind the slot or key.                                                                                                                                                                                                                                                                                                                                                                                             |
| Slot edit area          | A **Tags** tab beside Trim and tune and Edit audio: a New tag field that opens a menu of the Library's tags as you type (an ARIA combobox: arrows move through it, Enter or a click adds one, Escape closes it), over the slot's tags as chips, each with a remove button, or a short note on a lighter panel while it has none. The tab keeps the height of the tab it was opened from. No tick-box list, which only repeated the chips. Added after review, 2026-12-07. |

The same words everywhere: **Tags…** for the button, **New tag** for the field. A long tag is cut
short with an ellipsis (at 12rem), its whole name in a tooltip and in the accessible text, so one
tag can't crowd out the rest. Chips wrap onto further lines rather than hiding behind a count.

No shared type changes: tags still go through `SampleLibrary.update`, and a slot's sample comes
from the Set's `files`.

### 4.2 Later: tags in the Slots table, the picker and one filter bar

Not in phase 1a, kept for later:

- **Chips in the Slots table and the slot picker.** A Tags column on wide screens (under the name
  on narrow ones), from the slot's Library sample, and the tags of each sample in the picker.
- **One filter bar.** The tag chips of §4 (require, exclude) above the Library list, the Slots
  table and the slot picker, as one filter that belongs to the Samples screen, so choosing `808`
  in the Library and switching to Slots keeps it (decision 14). In the Slots table it combines with
  _Filled_ and _Favourites_; a required tag hides empty slots and slots with no Library sample, and
  the count above the table says how many slots the filter hides.
- **Ticking slots.** A tick box per slot and the same bar as the Library, with **Tags…** acting on
  the ticked slots' samples, skipping (and counting) slots with no Library sample.

## 5. B. Roles

**The list** (13, one per sample, optional):

`kick`, `snare`, `rim`, `clap`, `closed-hat`, `open-hat`, `tom`, `cymbal`, `perc`, `bass`, `synth`,
`vox`, `fx`

The labels come from the locale files; the ids are stored. "Loop" isn't a role: it's a facet (§6).

**Suggestions from names.** A pure `suggestRole(name, folders)` in `src/lib/workspace/roles.ts`
splits the file name and folder names into words (separators, digits and camelCase) and matches
them against a table, case-insensitively, whole words only:

| Role         | Words                                                      |
| ------------ | ---------------------------------------------------------- |
| `kick`       | kick, kik, kck, bd, bassdrum                               |
| `snare`      | snare, snr, sd                                             |
| `rim`        | rim, rimshot, rs, sidestick, stick                         |
| `clap`       | clap, clp, cp                                              |
| `closed-hat` | chh, ch, closedhat, hihat, hh, hat (when not marked open)  |
| `open-hat`   | ohh, oh, openhat, open (with hat)                          |
| `tom`        | tom, tm, lt, mt, ht                                        |
| `cymbal`     | cymbal, crash, ride, cy, cr, rd, splash, china             |
| `perc`       | perc, shaker, conga, bongo, cowbell, cb, tamb, clave, wood |
| `bass`       | bass, sub (not with drum)                                  |
| `synth`      | synth, stab, chord, pad, lead, pluck                       |
| `vox`        | vox, vocal, voice, chant                                   |
| `fx`         | fx, sfx, riser, impact, noise, sweep                       |

A folder word counts too (`Kicks/` suggests kick), the file name wins over the folder, and no
match means no suggestion. The table is the whole rule, so it is tested as a table.

**Where suggestions show.** On import, each tray row shows the suggested role; the import applies
suggestions only if "Suggest roles" is ticked (decision 6). In the Library, a Role column and a
bulk **Set role** action; samples with a suggestion but no role offer it with one action.

### 5.1 Suggestions from sound (phase 2b)

Names miss a lot: `hit_014.wav`, `Untitled 3.wav`, a pack that names files by number. So a
one-shot with no role from its name can get one from how it **sounds**, by comparing it with
samples whose role the user has already confirmed. This is what Ableton, Loopcloud, Sononym, XO
and Atlas do by analysis ([tagging-comparison.md](tagging-comparison.md)); here it learns from the
user's own Library rather than a model shipped with the app.

**Measuring a sample.** A pure `soundFeatures(channels, sampleRate)` in
`src/lib/wav/features.ts` reads the first 500 ms (or the whole sample, if shorter) and reuses the
FFT in `fft.ts` and the log-spaced bands in `onsets.ts`:

| Feature             | Tells apart                                           |
| ------------------- | ----------------------------------------------------- |
| Spectral centroid   | Bright hats and cymbals from kicks and toms           |
| Spectral flatness   | Noisy hats, snares and claps from tonal toms and 808s |
| Energy below 150 Hz | Kicks and bass from everything else                   |
| Band profile        | The overall shape, from the onset bands, normalised   |
| Attack time         | Hits from swells and pads                             |
| Decay time          | Closed from open hats; rims from toms                 |
| Hits in 30 ms       | Claps, which are several quick hits                   |

Features are scaled across the Library before comparing, so no one feature dominates. They're
computed once per sample, when it's added or first needed, and stored in IndexedDB as a field of
the database record only (not a shared type), so comparing against the whole Library stays quick.

**Comparing.** The nearest five samples with a **confirmed** role vote, weighted by closeness.
Suggested roles never vote, so a mistake can't spread. A role is suggested only when the vote and
the distance both pass thresholds set by the accuracy test below; otherwise there's no suggestion.
Only one-shots (the 2-second facet, decision 7) are compared; loops get none.

**Starting from nothing.** While a role has fewer than five confirmed samples, simple rules over
the same features stand in (for example: most energy below 150 Hz and short means kick; bright,
noisy and decaying in under 150 ms means closed hat). Their thresholds also come from the
accuracy test.

**Name and sound.** A role from the name wins; sound only fills gaps (decision 11). Sound
suggestions look and behave like name suggestions (§5): offered, applied in bulk if the user
chooses, and easy to undo.

**Sounds like this.** The same features order samples by closeness, so **Swap** (§7) offers the
closest-sounding samples of the role first, and the Library gets a **More like this** action, as
XO's Kit Similarity does.

**Accuracy test first.** Before any UI, measure it:

- A script in `scripts/` runs the features and the comparison over a labelled folder of drum hits
  kept **outside the repo** (AGENTS.md allows no binary files), where each sample's folder is its
  role. It reports, for each role and each threshold, how often a suggestion is right (precision),
  how often it suggests at all (coverage), and what gets confused with what.
- Two sets: a free CC0 drum pack, for numbers anyone can repeat, and the user's own Library with
  its confirmed roles (decision 12).
- The bar: suggestions for kick, snare, clap, closed hat and open hat right at least 90 % of the
  time, holding back rather than guessing (decision 13). If it isn't met, it doesn't ship; the
  thresholds that meet it are written into this plan.
- Unit tests use the generated drums in `src/test/fixtures/drums.ts` to test the features and the
  plumbing, not the accuracy.

**Not now: a trained sound classifier.** A model such as Google's YAMNet, which knows bass drum,
snare, hi-hat and cymbal, would be a new dependency (WP0) and a download of several megabytes. It
needs WebAssembly or a worker, which `public/_headers` blocks today (`script-src 'self'` without
`'wasm-unsafe-eval'`, and `worker-src 'none'`). It was also trained on everyday recordings rather
than electronic drums. Revisit it only if the accuracy test falls short.

## 6. C. Facets

Computed from what a sample already stores, shown as filters beside the tags:

| Facet                  | Rule                                                                                        |
| ---------------------- | ------------------------------------------------------------------------------------------- |
| Fits the patch sampler | `md7.info.frames` ≤ `LIMITS.patchSamplerMaxFrames` (524 288 frames, about 10.9 s at 48 kHz) |
| One-shot or loop       | Shorter or longer than a threshold (decision 7)                                             |
| Mono or stereo         | `md7.info.channels`                                                                         |
| Made from              | `derivedFrom` set: an edit or a slice                                                       |
| Used                   | In a Set, the same test the Library's Remove unused samples makes                           |

The first is the one that matters on the device: a longer sample only works streamed (ref 06).

## 7. D. Build a kit from tags

**Templates.** A template names a role for each of the 13 keys. The kit's keys, C4 to C5, line up
with notes 36–48 of the General MIDI drum map, which puts hats on the black keys. Two templates to
start, as data in `src/lib/card/kit-templates.ts`:

| Key | General MIDI (36–48) | Electronic (draft) |
| --- | -------------------- | ------------------ |
| C4  | kick                 | kick               |
| C#4 | rim                  | rim                |
| D4  | snare                | snare              |
| D#4 | clap                 | clap               |
| E4  | snare                | snare              |
| F4  | tom                  | tom                |
| F#4 | closed-hat           | closed-hat         |
| G4  | tom                  | perc               |
| G#4 | closed-hat           | closed-hat         |
| A4  | tom                  | cymbal             |
| A#4 | open-hat             | open-hat           |
| B4  | tom                  | fx                 |
| C5  | tom                  | bass               |

**Fill from tags.** (Taken off the Pads screen on 2026-12-20 for the time being; `use-kit-fill.ts` still
holds the fill.) A dialog on the Kit screen: pick a template and a source (one or more tags,
with the same chips as §4). For each key, the editor takes the next sample with that key's role
from the source, not already used in this fill, and places it. A key whose role has no match is
left as it was, as loop slicing does (`loop-slicing.md` §10.3), and the result lists those keys.

- **Order:** natural name order by default, so `Kick 01` comes before `Kick 02`; a **Shuffle**
  button re-runs the fill with a random pick.
- **Mixing sources:** a source per role is possible later (kicks from `808`, hats from `909`);
  v1 keeps one source for the whole fill (decision 9).
- **Swap one key:** each key's menu gets **Swap for another _role_**, which steps through the
  source's other samples of that role.
- **Placement:** `planKitPlacement` places onto consecutive keys today. Fill needs explicit keys,
  so `src/lib/card/model.ts` gains a variant taking `(sampleId, key)` pairs. Files go into a card
  folder named after the source tag, with the 32-per-folder spill from batch import.

Everything is a Set edit, so it autosaves, validates and can be undone through Set versions.

## 8. E. Tags on the Kit screen and in Sets

- **Tag crates.** Beside All, Favourites and Unused, a crate per tag (a select, as there may be
  many), built by tracing each slot's file to its Library sample (`SetRecord.files`).
- **A Set's tags.** The Set's details list the tags and roles of the samples it uses, with counts.
  Tagging Sets themselves would add a field to `SetRecord`, a SET0 change; not proposed.
- **Favourites.** Card favourites mark card paths; tags mark Library samples. Folding favourites
  into a built-in tag would mean moving them to samples, and card files not in the Library would
  lose theirs. Leave them separate (decision 10).

## 9. Shared types, packages and phases

| Change                                                                             | Owner | Phase |
| ---------------------------------------------------------------------------------- | ----- | ----- |
| `SampleQuery`: `tags?: string[]` and `notTags?: string[]` replace `tag` (done)     | WP0   | 1     |
| `normaliseTags` folds case; `tagKeys` and the `tagKey` index, migration v5 (done)  | WP6   | 1     |
| `LibrarySample.role?: SampleRole`, the `SampleRole` union, `update` accepts `role` | WP0   | 2     |
| `SampleQuery.role?` and facet filters                                              | WP0   | 2     |
| Database: a `role` index, through a new entry in `MIGRATIONS`                      | WP6   | 2     |
| Kit templates and per-key placement in `src/lib/card/`                             | WP1   | 2     |
| `soundFeatures` and the comparison in `src/lib/wav/` (done)                        | WP3   | 2b    |
| Stored features per sample: a store on `Device` (WP0), not built (§13)             | WP0   | 2b    |

No new packages.

1. **Phase 1, tidy and search** (§4): multi-tag and exclude, case folding, the tag manager, slice
   tags. Small, useful at once, and needed before roles.
   **Phase 1a, adding tags** (§4.1): one Tags… picker in the Library rows, the detail pane, the
   ticked bar, the import tray and the slot and kit key menus. The Slots table's tags and the
   shared filter bar (§4.2) come later.
2. **Phase 2, roles and kit fill** (§5–7): roles, suggestions, facets, templates, fill and swap.
   One feature: roles are only worth adding once something builds kits from them.
3. **Phase 2b, suggestions from sound** (§5.1): the accuracy test first, then features,
   suggestions and More like this. After phase 2, because it learns from confirmed roles.
4. **Phase 3, Kit screen and Sets** (§8): tag crates and a Set's tags, after phase 2.

Each phase is one session and one PR. The Set zip import (item 8 of
[unblocked-work.md](unblocked-work.md)) may tag imported samples with the Set's name; that's its
own decision and doesn't depend on this plan.

## 10. Accessibility and tests

- Tag chips are one tab stop moved with the arrow keys, `Home` and `End`; `Enter` or `Space`
  toggles required and `-` or `Delete` toggles excluded (also the chip's own − button), and the
  chip's accessible name says which state it is in.
- The chip field's suggestions follow the ARIA combobox pattern: arrows move through the list,
  `Enter` picks, `Escape` closes it. Each chip's remove button names its tag.
- The Tag… menu is one tab stop for the filter box and one for the list. The arrow keys move
  between checkboxes, and each mixed box is announced as "mixed". Opening and closing come from
  `popover`, so `Escape` closes it and focus goes back to **Tag…**.
- A tag action on a slot with no Library sample is disabled, with the reason as its accessible
  description.
- The tag manager and fill dialogs are native `<dialog>`s with no Cancel in the footer; progress
  is `role="status"`, failures `role="alert"`.
- Each new dialog gets an axe state; each interaction a rendered test of names and keyboard route;
  a Playwright journey per phase (phase 2: import a folder of drums, accept the suggested roles,
  fill a kit from the folder tag with the General MIDI template, swap one key).
- Unit tests: `suggestRole` as a table, `matchesQuery` with required and excluded tags, case
  folding, the duplicate-tag finder, template fill (missing roles, more candidates than keys,
  shuffle with a seeded random), per-key placement; for phase 2b, `soundFeatures` on the
  generated drums, the nearest-neighbour vote, the fallback rules, and that suggested roles never
  vote.

## 11. Decisions

All ten taken as recommended on 2026-12-04.

1. **Tag case:** fold case and keep the first spelling? **Recommended: yes.** The alternative keeps
   `Kick` and `kick` apart, as today.
2. **Existing tags:** fold the case of tags already stored, through a database migration, merging
   any that collide? **Recommended: yes**, in phase 1's migration: on each sample, not rewriting
   spellings across samples (§4, The index).
3. **Exclude tags in v1, or only require?** **Recommended: both**; excluding `loop` is the common
   case.
4. **Typed `tag:` filters in the search box?** **Recommended: not yet**; the chips cover it.
5. **Roles as a field or as reserved tags (`role:kick`)?** **Recommended: a field.** Reserved tags
   avoid a type change but leak into every tag list and can be typed by hand.
6. **Suggested roles on import: applied automatically, or offered?** **Recommended: offered**, with
   a "Suggest roles" option on by default that applies them and is easy to undo in bulk.
7. **One-shot or loop threshold:** 2 seconds, or whether the sample was sliced from a loop?
   **Recommended: 2 seconds**, shown in the filter's label.
8. **Templates in v1:** General MIDI and Electronic only, or also user-saved templates?
   **Recommended: the two built-in ones**; saving templates later is a WP0 store change.
9. **One source per fill, or per role?** **Recommended: one per fill** in v1.
10. **Favourites and tags:** keep separate? **Recommended: yes** (§8).
11. **When the name and the sound disagree:** which wins? **Recommended: the name**; sound only
    suggests where the name gives no role.
12. **Labelled sets for the accuracy test:** a CC0 pack, your own Library, or both?
    **Recommended: both**: the pack for repeatable numbers, your Library for real material.
13. **The accuracy bar:** 90 % right on kick, snare, clap, closed hat and open hat, holding back
    otherwise? **Recommended: yes.**
14. **Filter scope:** one tag filter shared by the Library, Slots and picker, or one per tab?
    **Recommended: shared**, kept for the session only (not saved), so a tag chosen in one tab
    narrows the others.
15. **Tag menu order:** names only, or the most-used first once there are many?
    **Recommended: names up to twenty tags, then the most-used first**, with the filter box for
    the rest.

## 12. Phase 2 as built

Built 2026-12-06, with decisions 5–10 as recommended: roles are a field, suggestions are applied on
import while Suggest roles is ticked (on by default), one-shots are under 2 seconds
(unless the file says otherwise, since 2026-12-28: [import-metadata.md](import-metadata.md) §9), the two
built-in layouts only, one source per fill, and favourites stay apart from tags.

- **Types (WP0).** `SAMPLE_ROLES` and `SampleRole`, `SAMPLE_FACETS` and `SampleFacet`,
  `LibrarySample.role`, `SampleQuery.role` (a role or `none`) and `SampleQuery.facets`, and
  `SampleChanges` for `update`, where a `role` of null takes the role away. Database v7 adds a
  `role` index; `list` uses it when no tag is required.
- **Suggestions** (`src/lib/workspace/roles.ts`). The §5 table, with three rules it left open: when
  a name has words for two roles, the order kick, snare, rim, clap, open hat, closed hat, tom,
  cymbal, perc, bass, synth, vox, fx decides (`Sub Kick` is a kick, `Synth Bass` a bass); `bass` or
  `sub` with `drum` is a kick; and a plural word counts (`Kicks`). A Library sample with no role is
  offered the one from its name, else from its original file name with its tags standing in for
  the folders it came from.
- **Library.** A role select beside the search, kind toggles under the tag chips (turning on one of
  a pair, one-shot or loop and mono or stereo, turns the other off), the role in each row's
  details, a role select and a Use button for the suggestion on the picked sample, a Role menu for
  ticked samples, and Give samples their suggested roles in the list's menu. The **Used** facet was
  left out: each row already says how many Sets use the sample, and Remove unused samples does the
  rest.
- **Fill** (`src/lib/card/kit-templates.ts`, `useKitFill`). The dialog previews what each key gets
  before anything is placed, so Shuffle re-picks in the preview rather than using slots up; In
  order puts the natural order back. The source can exclude tags as well as require them. A sample
  the Set already holds keeps its slot; the rest take the lowest free slots (`planFreeSlots`) in a
  card folder named after the first required tag, or in `samples/` for the whole Library.
- **Swap.** Takes from the last fill's source, or the whole Library before any fill. A slot only
  that key plays takes the new sample in place, so swapping uses no slots up; otherwise it takes a
  free slot.

Left for later: slices don't inherit their loop's role, and a role that's wrong can only be changed
by hand until phase 2b.

## 13. Phase 2b as built

Built 2026-12-09. Features, comparison, the accuracy test, Swap by sound and More like this are in;
suggesting roles from sound is built and tested but not shown anywhere until the accuracy test has
run on real drums (§5.1: if the bar isn't met, it doesn't ship).

- **Features** (`soundFeatures`, `src/lib/wav/features.ts`). As §5.1, over the first 500 ms, with
  three changes found while testing. The bands are 20 fixed in hertz (40 Hz to 16 kHz, spaced in log
  frequency) rather than onset detection's bins, whose width follows the sample rate, so one sound
  at 32 and 44.1 kHz measured differently. Every spectral measure stops at 16 kHz for the same
  reason. Hits are counted on the audio's first difference over a 4 ms window, which ignores a
  kick's ripple and a cowbell's beating but counts a clap's bursts.
- **Comparing** (`src/lib/wav/sound-match.ts`). Each feature is scaled by its spread across the
  samples compared, but never by less than a smallest difference worth hearing (a quarter octave
  of brightness, for one), so three hats to swap between don't make a trifle look large. The bands
  together weigh as much as two of the six other features. The vote takes every confirmed sample,
  and a role must have five confirmed for its win to count; otherwise the rules stand in, and only
  for a role with fewer than five. The first version let only roles with five vote, so a hat whose
  own role had four was out-voted by its neighbours.
- **Thresholds and rules.** Provisional, from the generated drums: the five nearest vote, the
  winner needs 60 % of the vote and a sample within 2.5 spreads. The rules: most energy below
  150 Hz is a kick; three or more hits in 40 ms is a clap; bright (centroid over 6 kHz), with no
  low end and not noise-flat is a closed hat if it decays within 150 ms, else an open hat; noisy
  and not low is a snare. They fit the generated drums, whose hats are tonal; real hats are
  noisier, which is what the accuracy test is for.
- **Accuracy test** (`src/lib/wav/role-accuracy.ts`). It runs through Vitest rather than as a
  script in `scripts/`, whose TypeScript setup has no `@/` alias for the app's code. Over the
  generated drums it runs with the unit tests; pointed at a folder outside the repo with one
  folder per role, it prints precision, coverage and confusions for each pair of thresholds and
  the rules alone:
  `SOUND_ROLES_DIR=/path/to/drums npx vitest run role-accuracy --silent=false`. Not yet run on a
  CC0 pack or a Library export (decision 12): that's the next step, and the thresholds it picks
  go here.
- **Features aren't stored.** They're measured when first needed and kept for the session, by
  sample id (the hash of the audio, so never stale). Storing them in IndexedDB, as §5.1 planned,
  needs a store the app can reach, which means a new member of `Device` (WP0); measuring is quick
  enough for now (a few milliseconds a sample).
- **Swap** takes the closest-sounding sample of the role first, closest to the sample the key had
  when a run of swaps began, so swapping again steps further away rather than back and forth, and
  comes round to where it started. Samples that can't be compared (loops) follow in name order.
- **More like this** is in the picked sample's menu in the Library. It orders the one-shots the
  filters show by how alike they sound, the sample first, with a status line above the list and
  Back to name order. Loops aren't compared: the item is disabled for one and says why.

Left for later: showing sound suggestions (the import tray, the Library's suggested role and Give
samples their suggested roles) once the accuracy test passes, by having `suggestSampleRole` fall
back on `roleBySound` with the Library's confirmed roles.

## 14. Phase 3 as built

Built 2026-12-09.

- **Tag crates.** Under the crate rail on the Kit screen, a select labelled **Only slots with**
  lists the tags, then the roles, of the Library samples behind the Set's slots, each with how
  many slots carry it (`tagCrates`, `src/lib/workspace/tag-crates.ts`). Choosing one narrows the
  crate; it combines with All, Favourites and Unused and with the search, rather than being a
  crate of its own beside them, since a tag is as useful among the unused slots as among them all.
  The count above the tiles says how many of the crate match, and an empty result names the tag.
  Slots whose file isn't a Library sample are in no tag crate. The select only shows once some
  slot's sample has a tag or a role. A tag taken off every slot stops narrowing.
- **A Set's tags.** The Sets screen has no details pane to list them in, so the select is where a
  Set's tags and roles are listed, with counts; roles are listed beside tags for the same reason.
  A details pane on the Sets screen is left for when there's more to show in it.
- **Keeping up.** The samples behind the slots are read again when the Set's files change and
  when a key's Tags… dialog closes (`useSetSamples`); tags given on the Samples screen show when
  the Kit screen next opens.
