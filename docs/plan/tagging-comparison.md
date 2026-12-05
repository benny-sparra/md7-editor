# Tags: how other tools do it, and how ours compares

Status: research, 2026-12-04. Compares the tagging built in PR #59 (phase 1 of
[tagging.md](tagging.md)) with sample managers, DAW browsers and one photo library, to decide what
to change before phase 2. Sources are listed at the end. Where a source was a forum post or a
retailer listing rather than a manual, the table says so.

## 1. What we have (PR #59, checked in a preview)

- **Library chips:** one flat row of chips under the search box, one per tag, each with its
  count. Clicking a chip cycles it off → required (✓, teal) → excluded (−, struck through). The
  counts are for the whole Library and don't change as other chips are set.
- **Adding tags:** a free-text "New tag" field and a **Tag _n_** button in the side panel, acting
  on the ticked samples (or all shown). It doesn't suggest existing tags.
- **A sample's tags:** shown as text ("808, loop") in the row and the details. A single tag can't
  be removed from one sample except by ticking it and using **Untag**.
- **Tag manager:** a dialog listing every tag with its count, to rename or delete one. Merging is
  renaming onto an existing tag; likely duplicates are offered when they exist.
- **Not yet:** roles, groups, kit building (phase 2), tag crates on the Kit screen (phase 3).

## 2. What others do

| Tool                           | How tags are organised                                                                                                            | Combining and excluding                                                                                                                   | Adding and editing                                                                                                                                                  | Automatic tags                                                                                        |
| ------------------------------ | --------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| **Ableton Live 12** browser    | Filter **groups** holding tags, tags can have subtags; factory groups are fixed, custom groups and tags can be renamed or deleted | Several tags with Ctrl/Cmd-click; the manual says tags "narrow" results but doesn't state AND or OR; no exclude                           | **Quick Tags** field with autocomplete; with several items selected, tags not shared by all are marked with an asterisk; Tag Editor of checkboxes; `#tag` in search | Sound analysis tags user samples up to 60 s; can be turned off; auto tags can be changed to user tags |
| **Ableton** Collections        | Seven colour labels, separate from tags                                                                                           | One colour at a time                                                                                                                      | Keys 1–7                                                                                                                                                            | —                                                                                                     |
| **Ableton** labels             | A saved search becomes a sidebar label                                                                                            | —                                                                                                                                         | **Add Label** from the results bar                                                                                                                                  | —                                                                                                     |
| **Komplete Kontrol / NKS**     | **Types** in two levels (type and subtype) plus **Characters**, an independent set                                                | Types: **any** of the selected (OR). Characters: **all** of the selected (AND)                                                            | Factory tags; user tags live in the preset files                                                                                                                    | —                                                                                                     |
| **Splice**                     | A **tag cloud** above the results, plus filters for instrument, genre, BPM, key, duration                                         | Click a tag to include; a separate red **minus** icon on each tag excludes it (added Dec 2023)                                            | Tags are Splice's                                                                                                                                                   | —                                                                                                     |
| **Loopcloud**                  | Tags sorted into categories in menus                                                                                              | Filter by tags; **right-click → Exclude** (from a user's account)                                                                         | **Tag Editor**: add, remove, rename                                                                                                                                 | Analysis on import: content type, instrument, BPM, key                                                |
| **Logic Pro** Loop Browser     | A grid of **keyword buttons** by category: instrument, genre, mood                                                                | Mac 10.1: keywords that share no loops with the selection are **dimmed**. iPad: paired descriptors, where choosing one excludes the other | Apple's tags                                                                                                                                                        | —                                                                                                     |
| **Sononym**                    | Automatic **categories** (loop, one-shot, kick, snare…), a sample can be in several                                               | —                                                                                                                                         | Manual tags since 1.6                                                                                                                                               | Classifier; auto tags can be turned off (forum)                                                       |
| **XLN XO**                     | Every sample is a dot on a map, coloured by **type** (kick, snare…)                                                               | Filters by type, length, "drumminess"                                                                                                     | —                                                                                                                                                                   | Analysis                                                                                              |
| **Algonaut Atlas 2**           | A map by type and timbre; maps per genre or brand                                                                                 | —                                                                                                                                         | Likes and dislikes                                                                                                                                                  | Analysis                                                                                              |
| **Lightroom Classic** keywords | A **hierarchy** of keywords, **synonyms**, **keyword sets** (up to 9)                                                             | Library filter                                                                                                                            | Suggestions from the photo's keywords and nearby photos                                                                                                             | —                                                                                                     |

**Kit building** in XO and Atlas works like our phase 2 plan: each pad or cell has a type, **New
Kit** fills every cell with a sample of its type, and filters limit what it picks. XO's Live
Filter narrows the random picks (typing "808" randomises only from matching samples), and its
**Kit Similarity** swaps pieces for similar-sounding ones. Reviews of Atlas say the generated kits
need hand-tweaking, which argues for a quick swap per key as well as a whole-kit shuffle.

## 3. How ours compares

| Point                    | Others                                                                                        | Ours                                         | Verdict                                                                                                                                                              |
| ------------------------ | --------------------------------------------------------------------------------------------- | -------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Excluding a tag          | A **separate** control: Splice's minus icon, Loopcloud's Exclude menu item                    | Click the same chip twice                    | **Change.** A three-state cycle is hard to discover, and nobody else does it. Click includes; a separate − excludes                                                  |
| Counts                   | Logic dims keywords with no matches; good faceted search shows counts for the current results | Counts for the whole Library                 | **Change.** Counts should reflect the other active filters, and chips with no matches should dim                                                                     |
| Many tags                | Splice shows a cloud of the most relevant; Ableton and NKS use groups                         | One flat row of every tag                    | **Change before folder tags pile up.** A pack import can add dozens of folder tags. Show the most used, with "More tags…" and a filter field                         |
| Groups                   | Ableton groups, NKS Types and Characters, Loopcloud categories                                | None                                         | **Phase 2.** Roles become the first group (like NKS Types or Ableton's Sounds); other tags stay one group. No general hierarchy: Lightroom's shows the cost at scale |
| AND or OR                | NKS: OR within Types, AND within Characters                                                   | AND for every required tag                   | **Keep AND for tags; use OR for roles** in phase 2, so "kick or snare" works                                                                                         |
| Adding tags              | Ableton Quick Tags autocomplete; Lightroom suggestions                                        | Free text, no suggestions                    | **Change.** Suggest existing tags as you type, so `808` doesn't become `808 `, `TR808` and `808s`                                                                    |
| Several samples selected | Ableton marks tags not shared by all with an asterisk                                         | Untag lists every tag in the selection       | **Change.** Show which tags all ticked samples share and which only some do                                                                                          |
| One sample's tags        | Ableton: an × on each tag                                                                     | Text only                                    | **Change.** Tags in the details become chips with a remove button                                                                                                    |
| Search syntax            | Ableton: `#Drums`                                                                             | Not built (decision 4: not yet)              | **Revisit.** If it comes, use `#808` as Ableton does, not `tag:808`                                                                                                  |
| Saved searches           | Ableton labels, Bitwig saved searches                                                         | None                                         | **Later.** Useful once there are roles and facets                                                                                                                    |
| Automatic tags           | Ableton, Loopcloud, Sononym, XO, Atlas classify by **sound**                                  | Phase 2 suggests roles from **names**        | **Keep names for v1.** Every tool that auto-tags also lets users switch it off and correct it, so our suggestions should be easy to undo, as planned                 |
| Colour labels            | Ableton keeps seven colour Collections apart from tags                                        | Favourites only                              | **No change.** Matches decision 10: favourites stay separate                                                                                                         |
| Kit building             | XO and Atlas: typed cells, new kit, swap, filtered random                                     | Phase 2 plan: templates, fill, shuffle, swap | **Matches.** Make Swap and Shuffle respect the active tag filters, as XO's Live Filter does                                                                          |

## 4. Proposed changes

**In PR #59, before it merges** (phase 1 UI). All five built in PR #59 on 2026-12-04:

1. Exclude with its own control: clicking a chip toggles required; a − button on the chip (shown
   on hover and focus, always present for keyboard and screen readers) toggles excluded. Keyboard:
   `Enter` or `Space` toggles required, `-` or `Delete` toggles excluded. The accessible name still
   states the chip's state.
2. Counts that follow the other filters, and chips with no matching samples dimmed (still
   focusable, with an accessible description saying none match).
3. Show the most used tags (say 12) and a **More tags…** control with a filter field for the
   rest; set chips always stay visible.
4. Autocomplete in the **New tag** field from existing tags (a native `<datalist>` is enough).
5. Tags in a sample's details as chips with remove buttons; for ticked samples, show shared tags
   plainly and partly shared ones marked "some".

**In phase 2:** roles as the first chip group with OR inside it; Swap and Shuffle limited by the
active filters.

**Later:** saved searches, `#tag` typed filters, sound-based role suggestions.

## 5. Decisions

1. Exclude with a separate − control instead of the three-state cycle? **Recommended: yes.**
2. Counts follow the other active filters, and empty chips dim? **Recommended: yes.**
3. Show the most used 12 tags with "More tags…"? **Recommended: yes**, number open to taste.
4. Autocomplete when adding tags? **Recommended: yes.**
5. Removable tag chips in the details, and shared or partly shared tags for a selection?
   **Recommended: yes.**
6. Make changes 1–5 in PR #59 before it merges, rather than as a follow-up PR? **Recommended: in
   PR #59**, so the three-state chip never ships.

## Sources

- [Ableton Live 12 manual: Working with the Browser](https://www.ableton.com/en/live-manual/12/working-with-the-browser/)
- [Ableton: Browser and Tags in Live 12 FAQ](https://help.ableton.com/hc/articles/11425042663708)
- [Native Instruments: Komplete Kontrol manual, Browser](https://www.native-instruments.com/ni-tech-manuals/komplete-kontrol-manual/en/browser)
- [Native Instruments: updating user presets to the new tagging scheme](https://support.native-instruments.com/support/solutions/articles/69000879599-updating-user-presets-to-the-new-tagging-scheme-komplete-kontrol-maschine-)
- [Splice: Stacks updates, better search (Dec 2023)](https://splice.com/blog/stacks-updates-december-2023/)
- [Splice support: Finding sounds](https://support.splice.com/en/articles/8652594-finding-sounds)
- [Loopcloud: How to sort out your sample library](https://www.loopcloud.com/cloud/blog/5306-How-to-Sort-Out-Your-Sample-Library)
- [Loopcloud: how Nihil Young selects samples](https://www.loopcloud.com/cloud/blog/5346-How-Nihil-Young-Turns-Sample-Selection-Into-The-Fastest-Part-Of-The-Writing-Process) (a user's account)
- [Logic Pro 10.1: Loop Browser](https://help.apple.com/logicpro/mac/10.1/en.lproj/lgcp07b16ec8.html)
- [Logic Pro for iPad: Browser](https://support.apple.com/guide/logicpro-ipad/lpipe6ed0707/ipados)
- [KVR forum: Sononym sample management](https://www.kvraudio.com/forum/viewtopic.php?p=7242416) (forum)
- [MusicRadar: XLN Audio XO review](https://musicradar.com/reviews/xln-audio-xo)
- [XLN Audio: Endless inspiration with XO](https://www.xlnaudio.com/blog/endless-inspiration-with-xo)
- [Sound On Sound: Algonaut Atlas 2 review](https://www.soundonsound.com/reviews/algonaut-atlas-2?amp)
- [Adobe: Lightroom Classic keywords](https://helpx.adobe.com/lightroom-classic/desktop/organize-photos-in-lightroom-classic/keywords.html)
- [Bitwig: Tips for using Bitwig's browsers](https://www.bitwig.com/learnings/tips-for-using-bitwigs-browsers-258/)
- [UXmatters: Best practices for designing faceted search filters](https://www.uxmatters.com/mt/archives/2009/09/best-practices-for-designing-faceted-search-filters.php)
