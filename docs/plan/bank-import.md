# Bank import: your own DX7 and Juno-106 banks

Status: shelved, 2026-12-19, as the libraries view it builds on was removed. What follows is the
original proposal, 2026-12-06. Builds on the DX7 libraries in [sound-library.md](sound-library.md)
(PR #79), which this plan calls "the library".

## 1. Why

The bundled library can only hold voices with a clear licence. After the licence audit
(sound-library.md §8) that's the Aquanode banks and the AMY voices that aren't Yamaha's: about 340
voices. Most DX7 and Juno-106 sounds people own sit outside that: Yamaha's ROM and VRC cartridges,
commercial packs, Dexed collections, banks shared on forums, and dumps of their own synths. No
community Juno-106 bank has a licence we could bundle at all.

Letting people open their own files fills both gaps without the licence question: nothing is
bundled, and the files never leave the browser.

## 2. What the MD-7 allows

The same limits as the library (sound-library.md §1):

- **No way to send a patch.** The firmware reads no MIDI. Imported voices are read and exported,
  never sent. Send to MD-7 stays shown and disabled, with its reason.
- **Part of each DX7 voice is ignored.** `md7Fit` already says which settings; imported voices get
  the same fit.
- **Juno-106 patches carry over almost whole.** All 16 sliders and both switch bytes reach AMY (ref
  08 §1, 128 of 128 byte-identical). The HPF and chorus are global AMY effects, so a Juno patch
  changes them for everything on the bus (ref 08 §1.2). The fit for a Juno voice notes that one point.
- **No way to hear a voice.** No audition in the browser.

## 3. Scope of the first phase

**In:**

- Open files by picking or dropping them, singly or as a folder, as the sample import does:
  - `.syx` files holding DX7 messages (a 32-voice bulk dump, single-voice dumps, or several messages
    in one file).
  - Headerless 4,096-byte DX7 voice memory (`VMEM`), as some cartridge rips are.
  - `.syx` files holding one or more Juno-106 patch dumps (`F0 41 30 0n pp …`, 24 bytes each).
  - `.zip` files containing any of the above, since most collections ship zipped.
- Each file becomes one of **your banks**, named after the file and renamable. A DX7 file with more
  than 32 voices becomes several banks (`name 1`, `name 2`, …).
- Your banks appear in the libraries view beside the bundled collections, with the same table,
  search, filters, fit, favourites and export.
- Rename and remove your banks. Removing one asks first.
- A per-file report after import: banks added, voices read, voices skipped and why, files refused
  and why.

**Out:** editing voices, Juno-106 tape (`.wav`) dumps, the Juno-106 Librarian's own file format,
plug-in preset formats (TAL-U-NO-LX, Dexed's `.dx7` program files), sending (sound-library.md §6) and
audition.

## 4. File formats

| Format                       | Recognised by                                    | Reader                                                      |
| ---------------------------- | ------------------------------------------------ | ----------------------------------------------------------- |
| DX7 32-voice bulk dump       | `F0 43 0n 09 20 00`, 4,104 bytes                 | `decodeDx7BankSysex` (exists)                               |
| DX7 single voice             | `F0 43 0n 00 01 1B`, 163 bytes                   | `decodeDx7VoiceSysex` (exists)                              |
| Several messages in one file | Split on `F0 … F7`, each message read on its own | New: `splitSysex`                                           |
| Headerless DX7 voice memory  | Exactly 4,096 bytes, no `F0`                     | `unpackDx7Voice` × 32 (exists)                              |
| Juno-106 patch dump          | `F0 41 30 0n pp` + 18 bytes + `F7`               | `decodeJunoSysex` (exists)                                  |
| Zip                          | `PK` signature                                   | `fflate`, with the limits and path checks of `read-set-zip` |

Anything else in a file (other manufacturers' messages, Juno manual-mode `31` or parameter `32`
messages, stray bytes between messages) is skipped and counted in the report, not an error.

## 5. Decisions

| Question                              | Decision                                                                                                                                                                                                                                                      |
| ------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Where do your banks show?             | In the libraries view's sidebar, as a **Your banks** collection above the bundled ones, collapsible like them. See §9 for how Juno-106 banks fit a tab named "DX7 libraries".                                                                                 |
| How are they stored?                  | A new IndexedDB store, `importedBanks`: id, name, synth (`dx7` or `juno106`), the voices as their source bytes (155-byte VCED for DX7, 18-byte tone data for Juno), the source file's name and SHA-256, and when it was added. A few KB per bank, so no OPFS. |
| The same file twice                   | Stored once, keyed by the file's SHA-256, as `SampleLibrary.add` does. The report says it was already there.                                                                                                                                                  |
| How is a voice identified?            | `bankId:slot`, as in the library. Imported bank ids are random (`u-` + UUID), so they never clash with bundled ids and favourites keep working after a rename.                                                                                                |
| Banks bigger than 32 voices           | DX7 files split into 32-voice banks, matching the cartridge size. Juno-106 files keep up to 128 patches in one bank, as the synth holds them (A11–B88). That needs slots 0–127 for Juno banks: a shared-type change (§7, IMP0).                               |
| Bad checksums                         | Read anyway, and flagged in the report. Many shared files carry a wrong checksum and Dexed loads them.                                                                                                                                                        |
| Bytes above 0x7F, out-of-range values | The voice is skipped and counted, the rest of the file still loads. (Aquanode Presets 3 failed this way: one bad voice shouldn't lose the other 31.)                                                                                                          |
| Names                                 | DX7 names are 10 ASCII characters. Control characters and bytes outside printable ASCII become spaces. Juno-106 dumps carry no name, so a Juno voice is named by its patch number (`A11`…`B88`). Names render as React text only.                             |
| Limits                                | A file of at most 1 MiB, at most 1,024 voices per file, at most 200 files per import, and the zip limits of `read-set-zip`. Checked before reading or inflating.                                                                                              |
| Exports                               | DX7: a voice or bank as `.syx`, as in the library. Juno-106: a voice as one patch dump, a bank as its dumps in a row, both from `encodeJunoSysex`. Rewriting fixes the checksum.                                                                              |
| Duplicates of bundled voices          | Kept in your bank. A voice identical to one in the library (the generator's 155-byte rule) shows "Also in AMY 02" so people can see it, and favourites stay separate.                                                                                         |
| Privacy                               | Files are read in the browser and stored in this origin's IndexedDB only. Nothing is uploaded, and no new permission or origin is needed. `THIRD_PARTY_NOTICES.md` and the in-app credits don't list your banks.                                              |
| Removing a bank                       | A dialog names the bank and its voice count. Its footer holds only Remove; close with × and Escape. Favourites of its voices go with it.                                                                                                                      |

## 6. Juno-106 voices in the view

- The table is the same, with **No.** showing the Juno patch number (`A11`…`B88`).
- Opening a voice shows the existing Juno-106 panel, read only. `JunoPanel` takes a factory index
  today and needs to take a `JunoPatch`, as `Dx7Panel` now takes a `Dx7Voice`.
- The fit column shows "Plays as written" with a note about the global HPF and chorus, instead of
  DX7 fit codes. The "Plays as written" filter includes Juno voices.

## 7. Work packages

| Package | Owns                                                                                                        | Builds                                                                                                                                                                                                                                                                                                                                   | Depends on |
| ------- | ----------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------- |
| IMP0    | `src/lib/patches/library/types.ts`, `ImportedBankStore` in `src/lib/workspace/types.ts` and its memory fake | Shared types: `ImportedBank` (id, name, synth, voices, source name and hash, added), the synth union, Juno slots 0–127 in `parseLibraryVoiceId` per synth, `ImportedBankStore` (list, add, rename, remove). Import result and issue codes.                                                                                               | PR #79     |
| IMP1    | `src/lib/patches/import/`                                                                                   | The readers: `splitSysex`, format detection, DX7 and Juno file reading, headerless VMEM, zip expansion with limits, name cleaning, 32-voice splitting. Returns banks plus a per-file report as codes. Tests with good files and hostile ones: truncated, oversized, no `F7`, nested zips, `..` paths, bytes above 0x7F, wrong checksums. | IMP0       |
| IMP2    | `src/lib/workspace/imported-bank-store.ts`, the `db.ts` migration, `Device` wiring                          | IndexedDB store with a migration test, keyed by id with a unique index on the file hash. `Device.importedBanks`.                                                                                                                                                                                                                         | IMP0       |
| IMP3    | `src/hooks/use-bank-import.ts`, `use-patch-library.ts`                                                      | Import from picked or dropped files and folders; the report; your banks merged into the library's catalogue, search, filters and favourites; rename and remove; Juno export.                                                                                                                                                             | IMP1, IMP2 |
| IMP4    | `src/components/patches/` library files, `juno-panel.tsx`, locales, `e2e/`, `ACCESSIBILITY.md`, a11y tests  | Import button and drop target, the report, Your banks in the sidebar, rename and remove, Juno rows and panel. Rendered tests of names and keyboard routes, an axe state for the report and the remove dialog, and a Playwright journey: import a DX7 and a Juno file, find a voice, favourite, export, remove.                           | IMP3       |

IMP1 and IMP2 can run at the same time after IMP0. No package needs a new dependency: `fflate` and
`idb` are already used.

## 8. Test fixtures

No binary files in the repository (AGENTS.md). Fixtures are built in code in `src/test/fixtures/`
from the encoders that exist (`encodeDx7BankSysex`, `encodeDx7VoiceSysex`, `encodeJunoSysex`) with
made-up voices, plus hand-built broken variants. No Yamaha, Roland or other third-party voice data
in fixtures.

## 9. Open questions

- **The tab name.** The tab was renamed "DX7 libraries" so people know the voices come from outside
  the MD-7. Juno-106 banks don't fit that name. Options:
  - Rename it "Libraries" and group the sidebar by synth (DX7: AMY, Aquanode, your DX7 banks;
    Juno-106: your Juno banks). Recommended: one place for every outside voice.
  - Add a third tab, "Juno-106 libraries", holding only your Juno banks.
  - Keep "DX7 libraries" and add Juno-106 import later, when there's a Juno library to bundle.
- Should a file that's all duplicates of a bank you already imported be refused, or added as a
  second bank?
- Juno-106 tape dumps (`.wav`) are how many Juno banks circulate. Worth a later phase? The Juno-106
  Librarian decodes them, but its code would need a licence check before we read it for the format.
- Should your banks travel with a Set zip, so a shared Set carries the voices it was made with? Not
  while nothing can be sent to the MD-7.

## 10. Done when

- Picking or dropping DX7 and Juno-106 `.syx` files, headerless VMEM and zips adds your banks, and
  the report lists every file's result.
- Your banks show in the libraries view with search, filters, fit, favourites and export, and survive
  a reload.
- A bank can be renamed and removed.
- Every reader is tested with hostile input as well as good input.
- `npm run check`, `npm run test:a11y` and the new e2e journey pass.
