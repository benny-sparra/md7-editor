# Sound library: other people's DX7 voices

Status: built, then removed on 2026-12-19 along with My patches, because the MD-7 can't receive a
patch. The code is in git history. What follows is the original proposal,
2026-12-04. The FM1 Editor & Librarian ships a catalog of 76 DX7 banks by other programmers. This plan adds a similar library to the MD-7 editor, sized to what the MD-7 can do
today.

## 1. What the MD-7 allows

- **No way to send a patch.** The firmware reads no MIDI, so nothing can reach the MD-7's patch
  memory (ref 09, upstream issue `moriarty486/md7_sound_engine_amy#1`). AMY could hold a user patch
  (`u` with `K1024+`, ref 04 §13), but only in RAM until power-off.
- **Part of each DX7 voice is ignored.** The MD-7's engine drops keyboard level and rate scaling,
  per-operator velocity sensitivity, LFO delay, transpose and key sync (ref 08 §2.2). A library
  voice that relies on them will sound different on the MD-7 than in Dexed or on a DX7.
- **No way to hear a voice.** The patch preview is switched off (`PATCH_PREVIEW_SUPPORTED`), and the
  editor has no synth engine in the browser.

So the first phase is a librarian: find, read and export voices. Sending waits for firmware (§6).

## 2. Scope of the first phase

**In:**

- A bundled catalog of DX7 banks, each a standard 32-voice bulk file (4,104 bytes), loaded on
  demand.
- Browse by bank, and search voice names across every bank without loading the banks.
- Open a voice in the existing DX7 panel, read only, as the factory patches are today.
- An **MD-7 fit** for each voice: which of the ignored settings it uses, and a filter for voices
  the MD-7 plays as written.
- Favourites, kept in the browser.
- Export a voice or a whole bank as `.syx` for Dexed or a DX7.
- **Send to MD-7**, shown but disabled, its description saying the MD-7 can't receive patches yet.

**Out:** editing voices, importing your own `.syx`, Juno-106 banks, audition, sending (§6) and the
one-shot WAV route (§7).

## 3. Sources

| Source                                                                        | Banks         | Basis                                                                                                  | Phase              |
| ----------------------------------------------------------------------------- | ------------- | ------------------------------------------------------------------------------------------------------ | ------------------ |
| AMY `default-dx7-patches.bin`, voices 128–1023                                | 2 (64 voices) | MIT, already credited in `THIRD_PARTY_NOTICES.md`. Yamaha's factory voices are left out (below, §8)    | 1                  |
| [fm1-factory-presets](https://github.com/KingParamount/fm1-factory-presets)   | 4             | Dropped (2026-12-06). CC0 covers only the capture; the voices are Yamaha's ROM and VRC cartridges (§8) | When §8 is settled |
| [aquanode-soundscapes](https://github.com/aquanodemusic/aquanode-soundscapes) | 10            | CC0, copied unchanged from `public/dx7-banks/aquanode/`. Aquazone is left out (below)                  | 1                  |
| [mene311/fm1-banks](https://github.com/mene311/fm1-banks)                     | 26            | Not bundled (2026-12-06). Its MIT covers the scripts; the voices stay their programmers' (§8)          | Not planned        |
| Yamaha ROM 1A–4B, VRC 101–112, Grey Matter E!                                 | 35            | Not bundled (2026-12-06). Commercial cartridges; the FM1 editor records no licence for them (§8)       | Not planned        |

AMY's first 128 voices are the MD-7's factory patches 128–255, so the library starts at voice 128
and never repeats a factory patch. Of voices 128–1023, the 832 that match a voice in Yamaha's DX7
ROM 1A–4B or VRC 101–112 cartridges are left out (2026-12-06): AMY's MIT covers its code and
packing, not Yamaha's voices. `AMY_YAMAHA_VOICES` in `scripts/gen-patch-library.ts` pins their
indices, found by `scripts/find-amy-yamaha-voices.ts` against the banks the FM1 Editor & Librarian
bundles, which are not in this repository. The 64 left keep the file's order in two banks,
"AMY 01" and "AMY 02". The generator records which of them duplicate a voice in another bundled bank
(same 155 parameter bytes) and the catalog lists each voice once. A bank with no voice of its own
left isn't shipped: Aquanode Aquazone is left out (2026-12-06) because every voice in it is also in
Aquanode Presets 2. That leaves 12 banks and 339 voices, with 45 duplicates left out.

## 4. Decisions

| Question                       | Decision                                                                                                                                                                                                                                   |
| ------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Where does the library show?   | A second view on the Patches screen: "MD-7 patches" and "Library", as one tab group. The factory list keeps its route and behaviour.                                                                                                       |
| How are banks stored?          | As the `.syx` files themselves under `public/patch-library/<group>/`, fetched when a bank opens. The same files open in Dexed, and the FM1 editor's files are reused byte for byte.                                                        |
| How does search work unloaded? | The generated catalog holds every voice's name, group and fit, about 1,400 entries, so search and the fit filter need no fetch. Opening a voice fetches its bank.                                                                          |
| How is a voice identified?     | `bankId:slot` (slot 0–31). Bank ids never change once shipped, so favourites survive catalog updates.                                                                                                                                      |
| How is fit computed?           | `md7Fit(voice)` in `src/lib/patches/` returns the ignored settings a voice uses, as codes (`level-scaling`, `rate-scaling`, `velocity`, `lfo-delay`, `transpose`, `key-sync`). The neutral values are the ones ref 08 §2.2 counts against. |
| Favourites store               | A new `LibraryFavouriteStore` beside `PatchMetaStore`, keyed by voice id. Notes stay factory-only for now.                                                                                                                                 |
| Disabled Send to MD-7          | Shown so the gap is visible, as spec §9 does for the sound parameters. Its accessible description gives the reason.                                                                                                                        |
| Credits                        | Each group carries its source URL and licence in the catalog. The library view links them, and `THIRD_PARTY_NOTICES.md` lists every bundled group.                                                                                         |

## 5. Work packages

| Package | Owns                                                                                                                           | Builds                                                                                                                                                                                                                                                                                                                     | Depends on |
| ------- | ------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------- |
| LIB0    | `src/lib/patches/library/types.ts`, `LibraryFavouriteStore` in `src/lib/workspace/types.ts` and its memory fake                | The shared types: `LibraryGroup` (id, name, source URL, licence), `LibraryBank` (id, group, name, file), `LibraryVoiceEntry` (id, name, bank, slot, fit codes), `LibraryFitCode`.                                                                                                                                          | —          |
| LIB1    | `scripts/gen-patch-library.ts`, `public/patch-library/`, `src/lib/patches/library/` (except types), `THIRD_PARTY_NOTICES.md`   | The generator: AMY at the commit `gen-patch-sources.ts` pins, packed into 28 bank files; the CC0 Aquanode files copied with their SHA-256 checked. The generated catalog, `md7Fit`, `searchLibrary(query, filters)`, `loadLibraryBank(id, fetch)`. Tests: bank count and size, checksums, round trip, fit on known voices. | LIB0       |
| LIB2    | `src/lib/workspace/library-favourite-store.ts`, the `db.ts` migration                                                          | IndexedDB store for library favourites, with a migration test.                                                                                                                                                                                                                                                             | LIB0       |
| LIB3    | `src/hooks/use-patch-library.ts`                                                                                               | Headless hook: query, group, bank and fit filters, favourites, open voice, export bytes for a voice or bank. Errors as codes.                                                                                                                                                                                              | LIB1, LIB2 |
| LIB4    | `src/components/patches/` library files, `dx7-panel.tsx`, locale files, `e2e/` journey, `ACCESSIBILITY.md`, a11y and axe tests | The Library view and tab group. `Dx7Panel` takes a `Dx7Voice` instead of a factory index. Export downloads, the disabled Send with its reason, credits. Rendered tests of names and the keyboard route, an axe state, a Playwright journey: search, open, favourite, export.                                               | LIB3       |

LIB1 and LIB2 can run at the same time after LIB0. No package needs a new dependency.

## 6. Later: Send to MD-7

Needs, in order:

1. Firmware that accepts MIDI and feeds AMY's SysEx parser, or the Board A interface the upstream
   issue proposes.
2. The DX7-to-AMY conversion, a port of `fm.py` at the MD-7's older behaviour (ref 08 §2.2, §3).
3. A user patch slot that fits the MD-7's layout: 8 oscillators per voice, 4 voices.

Until patches persist, a sent voice lasts until power-off, and the UI must say so.

## 7. Option: a voice as a one-shot sample

Works on today's firmware: render a voice to a WAV in the browser and place it in a user slot
(258–359) through the existing Sets and card flow. Limits:

- The MD-7 plays samples one-shot with no loop (ref 06 §4), so only short sounds work: plucks,
  bells, electric pianos, basses. Pads and strings stop at the sample's end.
- No velocity response and one pitch-shifted sample across the keys.
- It needs a DX7 or AMY engine in the browser, a new dependency that only WP0 can add.

Worth a separate proposal only if a playable library before the firmware changes matters more than
the effort.

## 8. Open questions

- **Audit of the FM1 Editor & Librarian's banks (2026-12-06): none is bundled.** Under the test
  that dropped fm1-factory-presets (a licence on a repository that redistributes other people's
  voices doesn't clear those voices), every group is unclear:
  - Yamaha ROM 1A–4B (8 banks), VRC 101–112 (24) and Grey Matter E! disks 2, 5 and 7 (3) are
    commercial cartridges. The FM1 editor added them from Yamaha Black Boxes and records no licence.
  - mene311/fm1-banks (26): its LICENSE says the MIT covers the scripts only, and its voices come
    from Dexed_cart, MiniDexed_Library, Bobby Blues, Musical Artifacts and others. mene311's
    permission, given to the FM1 editor, can't clear voices they didn't make.
  - fm1-factory-presets (4) stays dropped: its CC0 covers only the capture and packaging, and its
    voices are Yamaha's ROM and VRC cartridges and Dexed_cart 1.0.
  - Aquanode (11, CC0) is the one clear group, and it's already here, byte for byte.
- **AMY's voices.** 832 of AMY's voices 128–1023 matched Yamaha's ROM 1A–4B (123) and
  VRC 101–112 (709) and are left out (§3). AMY took `default-dx7-patches.bin` from learnfm's
  `dx7db`, a de-duplicated scrape of dxsysex.com, so the 64 left have no recorded origin either.
  None matches a mene311 voice; one, "Bello 3~" (`amy-02:21`), has the same settings as
  VRC 110A's "Bello 3" under another name, and many others are named in Yamaha's factory style.
  Kept for now; decide whether to drop them too.
- **The MD-7's own factory DX7 patches** 128–255 (`src/lib/patches/factory-sources.ts`, AMY voices
  0–127) are probably Yamaha's too: all 128 match a ROM 1A–4B voice byte for byte. They are the
  device's own factory sounds, so nothing changes in this phase; decide whether the editor may keep
  carrying them.
- Juno-106: are there community banks with a clear licence? AMY ships only the 128 factory patches.
- Should a voice with a poor MD-7 fit be hidden by default, or only marked?

## 9. Done when

- The library lists every bundled bank, and search finds voices by name across all of them.
- Each voice shows its MD-7 fit, and the fit filter works.
- A voice and a bank export as `.syx` that Dexed opens, and `decodeDx7BankSysex` reads back
  unchanged.
- Favourites survive a reload.
- Credits for every group show in the app and in `THIRD_PARTY_NOTICES.md`.
- `npm run check` and the new e2e journey pass.
