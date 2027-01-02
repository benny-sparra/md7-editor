# Playing edited patches on the MD-7

Status: built 2026-12-20; playing edits while they're made was added 2026-12-31. Checks 1 to 7 and
10 below passed on a unit by 2027-01-01. With firmware 1.0.5 merged in, a saved edit, a live edit
and the computer keys passed again that day. On 2027-01-02, **Save to MD-7** in the patch's own
editor passed too: the edit lasted through a power cycle, a saved reset brought the factory sound
back, and another patch's edit on the card was kept. Checks 8 and 9 weren't tried; host tests cover
damaged lines. The editor side is in this repository. The firmware side is
[md7_sound_engine_amy#22](https://github.com/moriarty486/md7_sound_engine_amy/pull/22). Until the
owner merges and releases it, the MD-7 ignores the file and plays its factory patches, and the
editor plays a patch being edited in the browser.

## 1. What it does

The user's own versions of Juno-106 and DX7 patches go on the SD card in one file, `patches.txt`.
The MD-7 plays each in place of the factory patch with its number, in Free Play and on the
sequencer's tracks, with or without a computer. They last through a power cycle and travel with the
card.

## 2. How it works

| Step                                                                                                                             | Where                                                                  |
| -------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------- |
| An edit is kept in the browser, as before, with the version last saved to a card                                                 | `src/hooks/use-patches.ts`                                             |
| **Save to MD-7**, in a patch's editor, saves that patch over USB. **Save 3 edits**, over the list, saves every one not saved yet | `src/hooks/use-patch-save.ts`, `src/components/patches/patch-save.tsx` |
| Only those patches' lines change in the card's file                                                                              | `mergeCardPatches` in `src/lib/patches/card-patches.ts`                |
| A patch the card has from somewhere else is left, and the editor asks which to keep                                              | `ConflictQuestion` in `patch-save.tsx`                                 |
| **Make the card match this browser**, in the menu beside Save, says what will change, then writes exactly this browser's edits   | `src/components/patches/match-card.tsx`                                |
| `patches.txt` is written over USB or in a folder, through a temporary file                                                       | `savePatchEdits` and `savePatches` in `src/hooks/use-card.ts`          |
| The MD-7 reads it at boot, when a card goes in and after a USB sync                                                              | engine `main/patch_edits.c`                                            |
| Each line is checked before the synth sees it                                                                                    | engine `main/patch_text.c`                                             |
| AMY loads the edit in place of the built-in text                                                                                 | engine `main/amy/patches.c`, `patches_load_patch`                      |

The file's format and the rules a patch must pass are in the engine's `doc/patches_file.md`.
`src/lib/patches/card-patches.ts` writes and reads it.

Bit 6 of the capabilities in `HELLO` says the firmware reads the file. Without it, Save is off and
says why. A card opened as a folder can't say, so the dialog for matching the card always mentions
the firmware.

### While editing

With an MD-7 on USB, the editor also sends the patch being edited to the MD-7's memory, so its own
keys, the on-screen ones and the computer keyboard play the edit at once. Nothing is written to the
card.

| Step                                                                                         | Where                                                         |
| -------------------------------------------------------------------------------------------- | ------------------------------------------------------------- |
| The chosen patch goes over as `PATCH_EDIT`, again 80 ms after a change rests, latest winning | `src/hooks/use-md7-notes.ts`, `src/lib/patches/live-patch.ts` |
| The text is put together and checked by the same rules as the file                           | engine `main/patch_live.c`, `main/patch_text.c`               |
| It stands in for the card's version until another is sent, a sync ends or power goes         | engine `main/patch_edits.c`                                   |

Bit 7 of the capabilities says the firmware can. Without it, a patch being edited plays in the
browser.

## 3. Choices

- **One set of edits for the whole card**, not one for each set. Edits belong to the browser's
  workspace, like tags and favourites.
- **Save changes only the patches it's asked to**, so edits saved from another browser stay. A
  patch reset here comes off the card the same way. Matching the card to this browser is a separate
  action, as it can remove edits; its dialog lists every patch that will lose one first.
- **"Saved" is what this browser last wrote**, not a fresh look at the card, which would be slow
  over USB. After a change of card it can be wrong: the menu's two actions still write everything.
- **An edit stands in for its factory patch**, so the display firmware needs no change. The MD-7's
  screen goes on showing the factory name.
- **Text, not the Juno or DX7 bytes**, so the firmware needs no converters of its own. The cost is
  the checker: AMY trusts its input, and some letters restart the synth or start file transfers.
- **Not AMY's stored patches** (1024 and up). From reading the code, a stored Juno patch's EQ and
  chorus would be written to the wrong bus, outside an array. Replacing the built-in text takes the
  same path as a factory patch.

## 4. To try on a unit

Flash only the sound engine board. Then, with a few Juno-106 and DX7 patches edited and saved:

1. Choose an edited patch in Free Play and compare it with the browser by ear. Choose one that
   isn't edited and check it's the factory sound.
2. Switch off and on. The edit is still there, also when it's the first patch to load.
3. Save another edit of the patch that's playing, over USB. It changes when the sync ends.
4. Reset it, save again, and check the factory sound is back.
5. Use an edited patch on a sequencer track.
6. Take the card out, then put it back: factory, then edited.
7. Hold four notes on a heavy DX7 edit and listen for dropouts.
8. Stop all notes, and leave Free Play and come back, with an edited patch chosen.
9. Damage one line of `patches.txt` by hand. Only that patch goes back to the factory sound.

10. With the editor connected, change a control and play the MD-7's keys: the edit is heard without
    saving. Switch off and on without saving, and the card's version is back.

Free Play's own filter and envelope controls still sit on top of every patch once touched, so an
edited filter may not be heard after the MD-7's cutoff has been moved.

## 5. Later, if wanted

- Show on the MD-7's screen that a patch is edited, or give edits names and numbers of their own.
  Both need the display firmware.
- Bring edits from a card back into the editor. The file would also need the Juno or DX7 bytes, as
  AMY text can't be turned back into settings exactly.
