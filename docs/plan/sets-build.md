# Sets: build plan for the card-folder phase

Status: built, 2026-12-04 (SET0–SET4 merged). This turns the [Sets proposal](sets.md) into work
packages for the part that can be built now. It doesn't cover sending to the device over USB or the
On device Set (`sets.md` §5–6): those wait for firmware that can write, delete and read back files.

## 1. Scope

**In this phase:**

- Many named Sets kept in the browser, each holding a manifest (slots, trim, pitch, kit) and the
  Library sample behind each file it uses.
- Editing on the Samples and Kit screens changes the **active Set**, not the open card.
- **Apply to card:** write the active Set to a card folder through File System Access. Only what
  differs is written, and the user sees the plan (files, bytes, removals) before anything changes.
- **Import card as Set:** open a card folder and keep its contents as a new Set, adding its WAVs to
  the Library.
- Duplicate, rename, delete and export a Set. Show where each Library sample is used.

**Not in this phase:** USB transfer, On device, patch settings in a Set, linked or shared edits
between Sets, Firefox fallbacks.

## 2. Decisions

These answered the questions that shape the types before SET0 started. The UI rows record what
SET4 built, which moved Sets onto Home instead of a Sets screen and a Card screen.

| Question                                           | Decision                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| -------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| What does the user edit?                           | The active Set. The card is only a target to apply to or import from.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| What does a first visit start with?                | A Set called "My first set" with an example drum kit (kick, snare, clap, hats and percussion, synthesised in code) on the first nine keys. It's made on load when there are no Sets. "New set" still makes an empty one.                                                                                                                                                                                                                                                                                                                                          |
| How are Set edits saved?                           | Automatically, to IndexedDB, after each edit (debounced). Each save keeps a version, up to 20 per Set, for undo. "Apply to card" is the only explicit write.                                                                                                                                                                                                                                                                                                                                                                                                      |
| What is in a Set?                                  | A `LoadInfo` exactly as it will land on the card, plus a map from each card path it uses to a Library sample id. Reusing `LoadInfo` keeps `model.ts` edits and `validate()` working unchanged.                                                                                                                                                                                                                                                                                                                                                                    |
| Patch settings in a Set? (`sets.md` §9)            | Not yet. Board A can't receive them. Add a field by migration when it can.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| How are card files matched to Library audio?       | By the SHA-256 of the 16-bit card copy (`md7`), not the original. Size first: a size mismatch is "different" without reading the file.                                                                                                                                                                                                                                                                                                                                                                                                                            |
| Does applying delete files?                        | Only when the user ticks "Remove files no longer used". The candidates are files a manifest on the card uses now that none will use afterwards, counting every set in `SETS/` ([sets.md](sets.md) §10). Mic takes, and files no manifest used, are never removed.                                                                                                                                                                                                                                                                                                 |
| How do mic takes enter the Library? (`sets.md` §9) | On import, a take the manifest uses comes in like any other WAV. Home lists the open card's unused takes with "Add to Library". Nothing is added without the user acting.                                                                                                                                                                                                                                                                                                                                                                                         |
| What happens when a card is opened?                | If `SETS/` names a Set this browser has, or the manifest matches the last apply of one, that Set becomes active. Otherwise nothing changes: "New set from card" beside New set imports it, and "Apply to card" in the active Set's menu writes over it.                                                                                                                                                                                                                                                                                                           |
| Has the card changed since the last apply?         | Each Set records the card label and manifest hash of its last apply. If the card's manifest now differs from both that and the Set, the apply plan warns before overwriting it.                                                                                                                                                                                                                                                                                                                                                                                   |
| Backups                                            | Unchanged: the first write to a card in a session downloads the backup zip, and the old manifest goes to `CardSnapshotStore`.                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| Exporting a Set                                    | As a zip of the manifest and its WAVs, built from the Library. "Ready-to-copy card folder" is Apply to an empty folder.                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| Persistent storage                                 | Requested when the first Set is created, as well as on first import.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| Where Sets show in the UI                          | The active Set's name in the header, with a switcher. Home (`/`) lists the Sets, picks the active one, and holds New set, a split button whose menu has New set from card and New set from zip; each Set's menu has Rename, Duplicate, Export and Delete, and the active Set's adds Apply to card and Versions. There is no Card screen: `/card` redirects to Home, which shows the open card's sets in the same grid as this browser's (those only on the card dashed), its checks and unused mic takes under them, and the active Set's checks in its own item. |

## 3. Shared types (SET0)

New file `src/lib/sets/types.ts`, owned by WP0 rules (shared):

```ts
import type { LoadInfo } from '@/lib/card/types'

export type SetId = string // crypto.randomUUID()

export interface SetRecord {
  id: SetId
  name: string
  createdAt: number
  updatedAt: number
  /** What the Set writes to a card. Slot `file` values are card paths. */
  info: LoadInfo
  /** The Library sample behind each card path `info` uses, keyed by lower-cased card path. */
  files: Record<string, string>
  origin: { kind: 'new' } | { kind: 'copy'; setId: SetId } | { kind: 'card'; cardLabel: string }
  /** The last time this Set was applied to a card. */
  applied?: { cardLabel: string; at: number; manifestHash: string }
}

export interface SetVersion {
  setId: SetId
  savedAt: number
  info: LoadInfo
  files: Record<string, string>
}

export interface SetStore {
  /** Every Set, most recently updated first. Manifests are small, so this returns them whole. */
  list(): Promise<SetRecord[]>
  get(id: SetId): Promise<SetRecord | undefined>
  /** Saves the Set and keeps a version (the oldest beyond 20 is dropped). */
  put(set: SetRecord): Promise<void>
  /** Deletes the Set and its versions. Never touches the Library. */
  remove(id: SetId): Promise<void>
  versions(id: SetId): Promise<SetVersion[]>
  /** Ids of the Sets that use a Library sample. */
  usedBy(sampleId: string): Promise<SetId[]>
  /** Calls `listener` after each change. Returns a function that stops the calls. */
  subscribe(listener: () => void): () => void
}
```

Other WP0-owned changes in the same package:

- `LibrarySample.md7` gains `sha256?: string`, the hash of the card copy. `add()` fills it. It is
  optional because an IndexedDB upgrade can't read OPFS; sync fills it in for older samples.
- `Device` gains `readonly sets: SetStore`. The real and emulated devices get an IndexedDB store
  and a memory store respectively once SET1 lands; SET0 wires `MemorySetStore` into both so the
  app keeps running.
- `src/lib/sets/memory-set-store.ts`: `MemorySetStore`, the in-memory fake.
- Fixtures in `src/test/fixtures/sets.ts`: `emptySet`, `typicalSet` (built from `typicalCard` with a
  matching `MemorySampleLibrary`), and a helper that seeds a library from a card fixture.
- `architecture.md` §5: add `src/lib/sets/` (SET2) and `src/lib/workspace/set-store.ts` (SET1) to
  the ownership table.

`CardSnapshot` and `CardSnapshotStore` stay as they are: they are about the physical card.

## 4. Sync (SET2)

Pure functions in `src/lib/sets/`, so they are testable against `MemoryCardStore`:

```ts
planApply(set, card: CardState, library, { activate?, current? }): Promise<ApplyPlan>
planActivate(card: CardState, setId, current?): CardWrites | null
applyPlan(store: CardStore, writes: CardWrites, readSample, { removeUnused }, onProgress): Promise<void>
importCard(store, entries, info, library): Promise<SetRecord>
exportSetZip(set, library): Promise<Uint8Array>
```

Since a card holds several sets ([sets.md](sets.md) §10), `CardState` includes what `SETS/` holds,
and a plan's writes are: new WAVs in the card root, the outgoing set's file if it needs saving, the
applied set's file, `load_info.json`, `SETS/active`, then any removals. Each file is saved by the
atomic rename. A failure stops the run; no WAV is written over, so until `load_info.json` is saved
the card plays as it did. All errors are codes.

## 5. Work packages

```
SET0 Shared types and fakes
 ├─ SET1 Set store (IndexedDB) ──┐
 └─ SET2 Sync and import ────────┴─► SET3 Hooks ─► SET4 UI
```

| Pkg  | Name                   | Owns                                                                                     | Depends on | Size | Prompt                                         |
| ---- | ---------------------- | ---------------------------------------------------------------------------------------- | ---------- | ---- | ---------------------------------------------- |
| SET0 | Shared types and fakes | `src/lib/sets/types.ts`, `memory-set-store.ts`, shared types, `src/test/`, device wiring | —          | S    | [handoff/set0-types.md](handoff/set0-types.md) |
| SET1 | Set store              | `src/lib/workspace/set-store.ts`, `db.ts` migration v2                                   | SET0       | S    | [handoff/set1-store.md](handoff/set1-store.md) |
| SET2 | Sync and import        | `src/lib/sets/` (not `types.ts` or the memory store)                                     | SET0       | M    | [handoff/set2-sync.md](handoff/set2-sync.md)   |
| SET3 | Hooks                  | `src/hooks/`, `src/lib/device/`                                                          | SET1, SET2 | M    | [handoff/set3-hooks.md](handoff/set3-hooks.md) |
| SET4 | UI                     | `src/components/`, `src/App.tsx`, locales, `e2e/`, `ACCESSIBILITY.md`                    | SET3       | L    | [handoff/set4-ui.md](handoff/set4-ui.md)       |

SET1 and SET2 run in parallel. The rules in `work-packages.md` apply to every package.

**Before SET0:** merge `feat/ui-iteration-1`. SET3 and SET4 rework the hooks and screens that
branch is still changing.

## 6. Tests that prove the phase

- Unit: `planApply` for each row of the `sets.md` §4 table, drift, a size match with a hash
  mismatch, case-insensitive paths, mic takes never removable, and a failed write leaving the old
  manifest.
- Unit: import then apply to the same card plans nothing.
- Hooks: editing autosaves, switching Sets swaps what Samples and Kit show, undo restores a version.
- Axe: Home with its Sets, the Set switcher, the apply dialog.
- Playwright (Chromium): create a Set, add a sample, apply to a seeded card, reopen the card and see
  "up to date"; import a card as a Set; switch Sets and see the transfer size change.

## 7. Afterwards: the device phase

When firmware can write, delete and read back files, the device becomes a second target for
`planApply`, and On device is a Set built from read-back. The `sets.md` §9 hashing question gets
answered then.
