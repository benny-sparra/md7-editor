# Sets: many editable collections, one card

Status: proposal, 2026-12-02. The card-folder part is planned in [sets-build.md](sets-build.md)
(packages SET0–SET4). USB transfer and On device (§5–6) wait for firmware.

## 1. Problem

"Card" currently means two different things:

1. **The physical SD card.** The device plays one `load_info.json` at the root: 102 user slots
   (258..359), a 13-key kit and the WAV files (ref 06 §6). The card can carry several of these, one
   of them active ([sysex-sync.md](sysex-sync.md) §5, §10 below).
2. **The thing the user edits.** A named collection of samples, slot settings and a kit.

Once the editor can keep many of (2) in the browser and send them to the device over USB, the two
need different names and different models.

## 2. Terms

| Term          | Meaning                                                                                                   |
| ------------- | --------------------------------------------------------------------------------------------------------- |
| **Set**       | A named, editable collection kept in the browser: slot records, kit, slot names, and later patch settings |
| **Library**   | The pool of sample audio that every Set draws from                                                        |
| **Card**      | The physical SD card (or a folder standing in for one). A target that a Set is applied to                 |
| **On device** | A special Set that mirrors what the connected MD-7 currently holds (§5)                                   |

"Card" stays in the vocabulary, but only for the physical target. "Bank" is avoided because the
factory patches already use it (Juno, DX7, piano, amyboard).

## 3. Library: share only audio, never edits

The Library already exists: `SampleLibrary` stores each sample once, keyed by the SHA-256 of its
bytes, in OPFS (`src/lib/workspace/types.ts`). The rules:

- **The Library holds only audio bytes, and they never change.** Same bytes, same entry, used by any
  number of Sets.
- **Anything editable belongs to the Set and is copied, not linked:** trim, pitch, slot name, kit
  assignment and patch settings. Editing a patch or a trim in one Set never affects another,
  because nothing editable is shared.
- **Destructive audio edits create a new Library entry** (new bytes, new hash). Sets that used the
  old version keep it. This is copy-on-write without the user having to know about it.
- Linked patches shared across Sets are out of scope. If they are wanted later, they should be an
  explicit opt-in.

In the UI:

- Each sample shows where it is used ("Used in 3 Sets").
- Deleting a Set never deletes audio.
- Removing unused samples is a separate action that the user confirms.

## 4. Sending a Set is a sync

Most of a Set is small. The manifest (kit, slot records, trim, pitch) is capped at 64 KB on the
device and is usually a few KB. Patch settings are similar. Only the WAV audio is large, and
SysEx over full-speed USB-MIDI is likely to manage tens of KB/s. A Set with 20 MB of samples
could take minutes to send in full.

So "send this Set" works out what's different and sends only that:

| Change                                       | What is sent                      |
| -------------------------------------------- | --------------------------------- |
| Trim, pitch or kit key changed               | The manifest only (near instant)  |
| Two samples added                            | Those two WAVs and the manifest   |
| Switch to a Set that shares half its samples | The missing half and the manifest |
| Sample removed from the Set                  | A delete and the manifest         |

Samples are matched by content hash, so a full-Set send usually costs little more than sending
the new audio. The UI shows the size of the transfer before it starts.

## 5. On device: individual items without breaking the model

The device's contents are shown as a special Set, **On device**, next to the user's own Sets.

- **Sending one item** (drag a WAV or patch onto On device) edits On device directly and transfers
  just that item, into a slot the user picks. This is for auditioning on the hardware without
  committing anything to a Set.
- **Sending a whole Set** makes On device a copy of it (by sync, §4).

On device records which Set it came from and whether it has drifted:

> **On device** · from _Live set A_ · 2 changes

From there the user can:

- **Update _Live set A_** with the device's changes.
- **Save as a new Set**.
- **Revert** the device to _Live set A_.

The user only ever deals with Sets and the device. The diffing stays out of sight.

## 6. Firmware needed

None of the transfer exists today. Board C ignores MIDI in, and there is no mass-storage mode
(ref 02 §1, ref 09). For this design the firmware needs to:

1. **Write** files and the manifest to the SD card over the Data port.
2. **Delete** files.
3. **Read back** what the device holds: the file list with sizes (hashes ideally), the manifest and
   the patch state.

Read-back is essential, not a nice extra. The device can change its own card without the editor
knowing: kit changes made on the hardware and mic takes (`MIC_TAKE_NN.WAV` in the card root) both
write to it. An editor that only remembers what it last sent would show the wrong drift and
could overwrite the user's work.

Patches live in Board A's memory, not on the SD card (ref 06). If a Set includes patches, sending
it touches both boards, as two transfers.

## 7. Effect on the current plan

- **Shared types (WP0).** `CardSnapshot` and `CardSnapshotStore` are keyed by `cardLabel`. A Set
  needs its own store (an id, a name, slot records, kit, the Set it was copied from) with
  snapshots per Set. `CardStore` keeps its name, since it is about the physical card.
- **"The card stays the source of truth"** (README §3) still holds for what the device will do.
  Sets are the source of truth for what the user has saved. Applying a Set to a card or device
  still re-validates against the target's real contents.
- **Card folders today.** Before USB transfer exists, applying a Set means writing it to a card
  folder through File System Access, the same sync as §4 with the folder as the target. Opening an
  existing card folder can offer "import as a new Set".

## 8. Storage cautions

- **Ask for persistent storage** when the first Set is created, not only on first import. Without
  it the browser may evict OPFS under storage pressure. `requestPersistence()` already exists.
- **Samples are stored twice:** the original and the 16-bit card copy. For large libraries,
  consider making the original optional.
- **Browser storage isn't a backup.** Exporting a Set should be easy to find, both as a zip
  (`backup-zip.ts`) and as a ready-to-copy card folder.

## 9. Open questions

- Can the firmware hash files on the device, or only report sizes and dates? Sizes alone make
  matching weaker.
- Should a Set hold patch settings from the start, or only once Board A can store and send them?
- How should mic takes recorded on the device enter the Library: automatically on read-back, or
  when the user saves On device as a Set?

## 10. Several sets on one card

Built 2026-12-14 ([sysex-sync.md](sysex-sync.md) §5), over card folders, with no firmware change.

```
/load_info.json      the active set, as today's firmware reads it
/*.WAV               one sample pool for every set on the card
/SETS/<id>.json      each set's manifest, plus its `id` and `name`
/SETS/active         the active set's id
```

- **The pool.** Applying a set reuses any card file with the same bytes (its own path first, then
  the set's last copy, the root and other manifests' files). Anything else is written to the root
  under a free, firmware-safe name. No WAV is ever written over, and the browser's set takes the
  paths the card ended up with.
- **Active.** A set whose manifest `load_info.json` holds is the active one. Failing that, it is
  the one `SETS/active` names, marked as changed: the MD-7 rewrites `load_info.json` itself.
- **Nothing is lost by switching.** Before `load_info.json` is replaced, what it holds is saved to
  the outgoing set's file, device edits included. A card from before this layout gets an entry for
  its set when the editor knows which one it is.
- **Removing** considers `load_info.json` and every set on the card. With any of them unreadable,
  nothing is offered for removal.
- **Switching** writes manifests only, after the same backup as an apply.
- **Untrusted files.** Set files are read up to 64 KB, at most 128 of them; ids are letters,
  digits, `-` and `_`, and must match the file name; slot paths that climb out of the card are
  refused (`card-sets.ts`).
- **Not yet:** removing a set from a card, and importing one that isn't active.
