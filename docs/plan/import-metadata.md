# Import: tags from the metadata in sample files

Status: proposal, 2026-12-05. Builds on batch import ([batch-import.md](batch-import.md)) and
tagging phase 1 ([tagging.md](tagging.md), on `claude/tagging-phase-1-dee2d2` until PR #59
merges). Assumes AIFF imports work, through our own decoder in `src/lib/wav/aiff.ts`
(`fix/aiff-import`). Needs one new package, `music-metadata`, as a WP0 request (§7).

## 1. Problem

Sample files often say what they are: a genre in RIFF INFO or ID3, keywords, a tempo and key in a
loop's `acid` chunk. Import ignores all of it. Today a file's tags are the batch's tags and its
folders (`tagsFor` in `src/hooks/use-import.ts`), so a loose file dropped on its own gets no tags.
Reading what the file already says gives the Library tags for free and helps the filters that
tagging phase 2 adds (one-shot or loop).

## 2. What `music-metadata` reads

Checked against the source of version 13.0.5 (MIT, ESM only) on 2026-12-05.

**Entry point.** `parseBuffer(bytes, { mimeType, size, path }, options)` and `parseBlob(file)`,
from the package's browser build (`lib/core.js`, the `default` export condition; Vite takes it).
Import already holds the file's bytes in `run()`, so `parseBuffer` is the one to use, with
`skipCovers: true` and `duration: false`. It returns `common` (fields mapped the same way for every
format) and `native` (each format's own tags by id).

**Size.** About 187 kB minified, 58 kB gzipped for the main chunk (bundlephobia); each format's
parser is a separate lazily loaded chunk. Dependencies: `strtok3`, `token-types`,
`@tokenizer/token`, `@borewit/text-codec`, `media-typer`, `content-type`, `win-guid`, `debug`.
Loaded with `import()` on the first import, it costs nothing at start-up.

| Format    | Where tags live                        | Mapped to `common`                                                                                                                       | Only in `native`                                                  | Not read                                                  |
| --------- | -------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------- | --------------------------------------------------------- |
| WAV       | `LIST/INFO`, an `id3 ` chunk, `bext`   | INFO: `INAM` title, `IART` artist, `IPRD` album, `ICMT` comments, `IGNR`/`GNRE` genres, `ICRD` date, `ISFT` encodedBy. ID3 chunk: as MP3 | `IKEY` (keywords), `ISBJ`; `bext.*` (BWF description, originator) | **`acid`** (tempo, key, one-shot), `smpl`, `inst`, `cue ` |
| AIFF/AIFC | `NAME`, `AUTH`, `(c) `, `ANNO`, `ID3 ` | `NAME` title, `AUTH` artist, `ANNO` comments; ID3 as MP3                                                                                 |                                                                   | **Apple Loops** (`basc`, `cate`, `trns`), `INST`, `MARK`  |
| MP3       | ID3v2, ID3v1                           | `TIT2` title, `TCON` genres, `COMM` comments, `TBPM` bpm, `TKEY` key                                                                     | `TXXX:*`                                                          |                                                           |
| FLAC, Ogg | Vorbis comments                        | `TITLE`, `GENRE`/`STYLE` genres, `COMMENT`/`DESCRIPTION` comments, `BPM` bpm, `KEY` key, `KEYWORDS` keywords                             |                                                                   |                                                           |

**So it doesn't read loop tempo and key from WAV or AIFF**, which is where sample packs put them.
The WAV parser lists the chunks it handles (`CSET`, `LIST`, `fact`, `fmt `, `id3 `, `bext`, `data`)
and skips the rest with a warning; the AIFF parser handles `COMM`, `SSND`, `ID3 ` and the four text
chunks. Tempo and key come back only from ID3 and Vorbis comments, so from MP3, FLAC and Ogg.

## 3. Our own loop-chunk reader

A small pure reader in `src/lib/wav/loop-info.ts` (WP3), beside `read.ts`, which already walks
RIFF chunks the way the device does:

- **WAV `acid`** (24 bytes; layout as libsndfile reads it): flags (bit 0 one-shot, bit 1 root note
  set), root note as a MIDI note, number of beats, time signature, tempo as a 32-bit float.
- **WAV `smpl`**: the MIDI unity note, for one-shots tuned to a pitch. Cheap to add while there.
- **AIFF `basc`** (Apple Loops): beats, root note, scale type (major, minor, neither), time
  signature, one-shot or loop. It stores no tempo: tempo is beats × 60 ÷ seconds, from the frames
  `aiff.ts` already reads. The `cate` chunk (Apple's instrument and genre descriptors) is
  undocumented; not proposed.

It returns data only: `{ bpm?, beats?, rootNote?, minor?, oneShot?, meter? }`, never text. A
malformed chunk gives `undefined`, not an error. Tests build WAVs and AIFFs with these chunks in
code (`src/test/fixtures/`), as for every other format.

## 4. Which fields, and as what

| Field                          | Proposal                      | Why                                                                                                       |
| ------------------------------ | ----------------------------- | --------------------------------------------------------------------------------------------------------- |
| Genre                          | **Tag**                       | Short, shared across a pack, exactly what tags are for                                                    |
| Keywords (`IKEY`, `KEYWORDS`)  | **Tag**, split on `;` and `,` | Written as tags by the tools that set them                                                                |
| Album (`IPRD`, `TALB`)         | Tag, off by default           | Often the pack's name, which the folder tag usually gives already                                         |
| BPM                            | **Field**, not a tag          | A tag can't answer "90 to 100 BPM"; `120 BPM` as a tag also stores an English word                        |
| Key                            | **Field**, not a tag          | Spellings vary (`Am`, `A min`, `8A`); a field holds one meaning and `t()` shows it in the user's language |
| One-shot flag (`acid`, `basc`) | **Field**                     | Feeds the one-shot or loop facet (tagging.md §6) better than the 2-second guess                           |
| Title                          | Neither                       | In packs it repeats the file name. Not used for the sample's name either                                  |
| Comment, BWF description       | Neither, for now              | Sentences and copyright notices, not labels. Could show in the details later                              |
| Artist, copyright, date        | Neither                       | Rarely useful for finding a sample                                                                        |

**Cleaning.** A pure `metadataTags(meta)` in `src/lib/workspace/` (WP6) turns what was read into
tags: split lists, trim, drop values that are empty, only digits, longer than 32 characters, or a
placeholder (`Other`, `Unknown`, `Genre`, `None`, compared without case), and keep at most 5 per
file. A pure `parseKey(text)` turns `Am`, `A minor`, `A min`, `Amin` into `{ tonic: 9, minor: true }`
and anything else into `undefined`; Camelot (`8A`) can come later.

**BPM and key need a WP0 change**: `LibrarySample.source.loop?: { bpm?: number; key?: { tonic:
number; minor: boolean }; oneShot?: boolean }`, filled on import. Until it lands, phase 1 below
reads tags only and stores nothing else.

## 5. How it fits import

**Where.** In `run()` in `use-import.ts`, after reading `original` and before `prepare`: read the
metadata (`music-metadata` and the loop reader, in parallel), then build the file's tags. It runs
in the queue, after the tray row exists, so the row's tags update when the file's status does.

**Order.** `normaliseTags([...batch, ...folders, ...fromFile])`, then `spell` as today. The batch's
tags come first, so a tag typed for the batch wins the spelling over the same tag from a file. An
`ImportItem` gains `fileTags: string[]`, the ones that came from the file, so the tray can show
them apart ("From the file: House, Deep").

**Added, not offered.** Import has no confirm step: files go into the Library as they are read. So
file tags are added when the option is on, the same as folder tags, and taken off with the
Library's bulk Untag or the tag manager. The tray shows which tags came from the file, and a
**Remove file tags** button on the tray takes this batch's file tags off its samples in one go.
This matches tagging.md decision 6 for roles: on by default, easy to undo in bulk.

**Off switch.** A **Tag from file metadata** checkbox beside **Tag with folders** in the import
panel's Tags fieldset, on by default, passed as `ImportOptions.metadataTags`. Off means the
metadata isn't read at all. A Settings default is not proposed: the folder option isn't remembered
either.

**Duplicates.** A file already in the Library gets the new batch and folder tags today. It gets
file tags too: same bytes, same tags, and it gives samples imported before this feature their file
tags if they're imported again.

**No metadata, or unreadable metadata.** Nothing happens: no tags, no warning, the file imports as
before. A parse that throws is caught and treated as no metadata; metadata never fails an import.
`music-metadata` doesn't decode audio, so it adds no format errors of its own.

**Speed.** Parsing reads headers and chunks only, from bytes already in memory. The cost that
matters is loading the package, once, on the first import.

## 6. Accessibility and tests

- The new checkbox has a name and a description from the locale files. The tray's "From the file"
  line is plain text in the row; **Remove file tags** reports with `role="status"` and is disabled
  with a reason while the batch is still importing.
- Unit tests: `metadataTags` as a table (lists, placeholders, digits, the limit), `parseKey` as a
  table, the loop reader on built `acid`, `smpl` and `basc` chunks (and truncated ones), and
  `use-import` with a fake reader for order, spelling, duplicates, the option off and a throwing
  parse.
- One Playwright journey: import a WAV with an INFO genre and an `acid` chunk, see the genre tag in
  the tray and the Library, untag it with **Remove file tags**. No new screen, so no new axe state.

## 7. Packages and phases

| Change                                                                       | Owner | Phase |
| ---------------------------------------------------------------------------- | ----- | ----- |
| Add `music-metadata` (^13) to `dependencies`                                 | WP0   | 1     |
| `src/lib/wav/metadata.ts`: lazy `parseBuffer`, returns the fields of §4      | WP3   | 1     |
| `metadataTags`, `parseKey` in `src/lib/workspace/`                           | WP6   | 1     |
| `ImportOptions.metadataTags`, `ImportItem.fileTags`, the read in `run()`     | WP8   | 1     |
| Checkbox, tray line, Remove file tags, locale strings                        | WP9   | 1     |
| `src/lib/wav/loop-info.ts`: `acid`, `smpl`, `basc`                           | WP3   | 2     |
| `LibrarySample.source.loop`; show BPM and key in details; BPM and key facets | WP0   | 2     |

1. **Phase 1, tags from metadata:** genre and keywords as tags, the option, the tray. One session
   and one PR once WP0 has added the package.
2. **Phase 2, tempo and key:** the loop reader and the WP0 field, then BPM and key in the details
   and as filters. Best done with tagging phase 2, whose facets they join.

## 8. Decisions

1. **Add `music-metadata`** (WP0), or write our own readers for INFO, ID3 and Vorbis comments?
   **Recommended: add it.** ID3 alone has three versions and text encodings; 58 kB gzipped, loaded
   only on import, is a fair price.
2. **Which fields become tags:** genre and keywords, with album off by default and title, comment,
   artist and date never? **Recommended: yes.**
3. **BPM and key as fields** (a WP0 change, phase 2) rather than tags like `120 BPM` and `Am`?
   **Recommended: fields.** Tags can't filter by range and would store English words.
4. **Added automatically when the option is on**, shown apart in the tray with Remove file tags,
   rather than offered for the user to accept? **Recommended: added**, as import has no step to
   accept them in.
5. **The option on by default**, per import, not remembered? **Recommended: yes**, like Tag with
   folders.
6. **Our own `acid`, `smpl` and `basc` reader** in `src/lib/wav/` for the tempo and key that
   `music-metadata` skips? **Recommended: yes, in phase 2.** Without it, tempo and key come only
   from MP3, FLAC and Ogg, which few sample packs use.
7. **Duplicates get file tags too?** **Recommended: yes**, as they get folder tags.
8. **Tempo and key from file names** (`Loop_120_Am.wav`), as roles are suggested from names?
   **Recommended: not in this plan.** It's a different source with its own errors; worth its own
   short plan after phase 2, since names are where most packs actually put tempo and key.
