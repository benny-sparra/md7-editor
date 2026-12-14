# Hardware pass

Status: plan, 2026-12-05, for the MD-7 arriving in the next few days. It expands the eight-item
checklist in [testing.md](testing.md) §6 into a full run. Each check names what the editor or the
fakes assume today, how to tell from the device, and what to change if the device disagrees.

Everything in the app was built against the firmware as read on 2026-12-01 (display `a58eecc`,
foc `f144708`, sound engine `a169f97`). The pass answers one question: **does the real unit
behave like the fakes?** Where it doesn't, the fake is wrong and gets fixed first, then the app.

## 1. Ground rules

- **Back up first.** Image the card that comes with the unit before anything writes to it (§3,
  B2). Do every write test on a second, spare card.
- **Don't update the firmware until the baseline is done.** Record the versions (B1) and run
  phases B–E on the firmware the unit ships with. If it differs from the pinned commits, note
  which rules may have moved, then decide whether to update and rerun.
- **Prefer evidence to impressions.** Use Board A's console dumps (`sl`, `bs?`, `tms`; ref 02 §6)
  for state, captured MIDI bytes for the monitor, and a recording of the audio output for trim and
  pitch. Listening is the fallback.
- **Nothing private goes in the repo.** Captures, manifests and screenshots are fine. Factory
  samples, anyone's real samples, local paths and the card image are not (`AGENTS.md`, Security).
- Record each result in the table in §11 as you go: pass, differs (with what you saw) or not run.

## 2. What to have to hand

| Item                                                | For                                                                                          |
| --------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| Two microSD cards, ideally one 32 GB and one 64 GB+ | the shipped card stays untouched; the spare takes writes. Lets FAT32 and exFAT both be tried |
| A card reader                                       | every card test                                                                              |
| Two USB-C data cables                               | Data port (MIDI) and Power-In port (Board A console) at once                                 |
| Headphones, and ideally an audio interface          | recording the headphone out for trim and pitch checks                                        |
| Chrome (current) on macOS; Windows if available     | port names and permissions differ by OS                                                      |
| A terminal serial tool (`screen` or similar)        | Board A console (`303A:1001`) on the Power-In port                                           |
| A screen reader (VoiceOver)                         | the monitor's announcements under real playing (§9)                                          |

## 3. Prep before it arrives

S1–S3 are built; S4 is done on the day.

| #   | What                                                                                                                                                                                                                | Why                                                                              |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------- |
| S1  | `node scripts/write-test-card.ts <card> <folder>` writes a fixture card to a folder, usually a blank SD card's root. With no arguments it lists the cards. It refuses a folder that already has visible files in it | the fixtures only exist in memory; the device needs real files                   |
| S2  | The `test-signals` card (`testSignalCard()` in `src/test/fixtures/cards.ts`). Its doc comment lists each kit key, what it's set to and what to expect                                                               | makes trim, pitch, listing order and limits measurable rather than judged by ear |
| S3  | **Save as JSON** in the MIDI log (footer → MIDI log). It saves up to the last 5 000 messages as `[ms since the first, ...bytes]`, one per line, with the input's name                                               | captures replace the synthetic fixtures in `src/lib/midi/fixtures.ts`            |
| S4  | Copy the results table in §11 into the pull request that records the pass, or fill it in here                                                                                                                       | one place for every verdict                                                      |

The `test-signals` card puts these on kit keys from C4:

| Key | File                          | Set to                    | Expect          |
| --- | ----------------------------- | ------------------------- | --------------- |
| C4  | `tones/SINE48_BASE60.wav`     | 1 kHz, 48 kHz, base 60    | 1 kHz           |
| C#4 | `tones/SINE48_BASE72.wav`     | base 72                   | 2 kHz           |
| D4  | `tones/SINE48_BASE48.wav`     | base 48                   | 500 Hz          |
| D#4 | `tones/SINE48_FINE50.wav`     | fine +50 cents            | about 1 029 Hz  |
| E4  | `tones/SINE44_BASE60.wav`     | 1 kHz, 44.1 kHz, base 60  | 1 kHz, like C4  |
| F4  | `ruler/RULER_FULL.wav`        | 20 clicks, 100 ms apart   | 20 clicks       |
| F#4 | `ruler/RULER_TRIM_3_TO_8.wav` | start 9 600, end 38 400   | clicks 3–8      |
| G4  | `ruler/RULER_FROM_2.wav`      | start 4 800, end 0        | clicks 2–20     |
| G#4 | `stereo/STEREO_L440_R880.wav` | 440 Hz left, 880 Hz right | stereo          |
| A4  | `limit/PATCH_UNDER.wav`       | just under 524 288 frames | arms as a patch |
| A#4 | `limit/PATCH_OVER.wav`        | just over                 | refused or cut  |

Every fifth ruler click (1, 6, 11, 16) is louder, to make counting easier. `listing/` holds
`F01.wav` to `F40.wav`, written in that order and in no slot, for C5. The editor flags that folder
and the A#4 slot; both are deliberate.

## 4. Phase B: baseline, no writes (about 30 minutes)

| #   | Check                                                                                                                  | Expected (ref)                                         | If it differs                                                                                    |
| --- | ---------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------ | ------------------------------------------------------------------------------------------------ |
| B1  | Firmware versions of boards A, B and C: Settings → Diagnostics, the boot log on Board A's console, or the flasher page | the commits in `docs/reference/README.md`              | note it; check the upstream diff for `load_info.c` and the WAV parsers; bump the conformance pin |
| B2  | Image the shipped card (Disk Utility or `dd`), then note its filesystem, allocation size and top-level contents        | FAT32 or exFAT (ref 06 §2)                             | update the card guidance in the app and ref 06                                                   |
| B3  | Open the shipped card in the editor, read-only (don't apply anything). Note every issue it reports                     | a firmware-written card raises no errors               | each issue is a false positive in `validate.ts`: fix the rule and add a test                     |
| B4  | Keep a copy of the shipped `load_info.json`, if any, with sample names replaced                                        | matches ref 06 §6 (pretty-printed by cJSON, version 3) | add it as a fixture; check `src/lib/card/cjson.ts` prints byte-for-byte the same                 |

## 5. Phase M: MIDI (about an hour)

Turn USB on in the device's MIDI page (Board C restarts, ref 02 §1). Open the app with
`?emulator=0`. Capture every stream with S3.

| #   | Check                                                                                                                                       | Expected (ref)                                                                                                                            | If it differs                                                      |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------ |
| M1  | Port names in Chrome on macOS (and Windows), USB and BLE                                                                                    | `MD-7 MIDI + HID` over USB, `MD-7 MIDI` over BLE; Windows may add a prefix (ref 02 §1–2)                                                  | update `MD7_PORT_NAMES` and `detect.ts`, with a test per name seen |
| M2  | The permission prompt and first connection, from a fresh profile                                                                            | one prompt for MIDI without SysEx; the monitor picks the MD-7 by itself (spec §8)                                                         | fix the flow; check the help text                                  |
| M3  | Single key at soft and hard strikes                                                                                                         | `9n note vel` then `Bn 01 vel`; off is `8n note 00` then `Bn 01 00`. Keys may always send velocity 100 (bug 9)                            | correct the parser and the virtual MD-7; note bug 9 for upstream   |
| M4  | Chord, fast repeats, all 13 keys, each octave shift                                                                                         | the shapes in `fixtures.ts`; octave shift moves notes off 60–72                                                                           | replace the fixtures with the captures                             |
| M5  | Change the channel to 10, then 16                                                                                                           | the status byte follows; the monitor shows the channel                                                                                    | fix `md7-state.ts`                                                 |
| M6  | Play the sequencer and the drum looper                                                                                                      | their notes come out too (ref 02 §4)                                                                                                      | add the captures as fixtures                                       |
| M7  | Set a disc to "MIDI CC7" and turn it                                                                                                        | nothing (bug 1; fixed by [sound engine #2](https://github.com/moriarty486/md7_sound_engine_amy/pull/2), so CC7 arrives on newer firmware) | if CC7 arrives, drop the "known limitation" text from the monitor  |
| M8  | Look for anything else: pitch bend, clock, program change, running status, CC123                                                            | none, except CC123 on panic (ref 02 §4)                                                                                                   | handle it in the parser, or ignore it on purpose with a test       |
| M9  | Unplug and replug the cable; switch USB off and on (Board C restarts); sleep and wake the computer, each while the monitor is open          | the monitor shows disconnected, then reconnects by itself                                                                                 | fix the reconnect path in `webmidi-access.ts`                      |
| M10 | Hold a key, pull the cable, release, replug                                                                                                 | no key stays lit                                                                                                                          | clear held notes on disconnect                                     |
| M11 | Another MIDI device connected too                                                                                                           | the MD-7 still wins; manual choice works                                                                                                  | fix the ranking                                                    |
| M12 | BLE: pair through Audio MIDI Setup, repeat M3–M5 and M9. Then turn USB on as well                                                           | same messages; BLE drops when USB is on (ref 02 §3)                                                                                       | add BLE fixtures; note timing differences                          |
| M13 | Compare the app's notes counter with the device's own after a minute of playing                                                             | equal                                                                                                                                     | find the dropped or doubled messages                               |
| M14 | With the Set on the card in Beat & Sampler, play the same keys with Sound from: Computer (Kit screen): soft and hard, chords of five, holds | the browser sounds like the device: four voices, the oldest cut by a fifth, louder when harder, cut at release                            | fix `kit-voices.ts` or `use-kit-player.ts`; note the latency       |

## 6. Phase C: card, editor to device (2–3 hours, the core)

Write each card with the editor (or S1), eject it properly, insert it with the unit off, then
power on. The device mounts the card only at boot (ref 06 §2).

| #   | Check                                                                                                                                                                                                                         | Expected (ref)                                                                                                                                                                                                       | Settles                                                                   |
| --- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------- |
| C1  | Apply a Set with a full kit. Power on, go straight to Beat & Sampler and play every key. Dump `bs?` and `sl` on the console                                                                                                   | unknown: keys may need re-assigning (ref 06 §8)                                                                                                                                                                      | spec §12 Q1; testing §6 #1                                                |
| C2  | Same card, fresh boot: open the SFX browser and the slot picker **before** Beat & Sampler                                                                                                                                     | unknown                                                                                                                                                                                                              | spec §12 Q2; testing §6 #2                                                |
| C3  | `brokenCard()`: assign and play each file on the device. For each, note whether the device lets you assign it, draws a waveform, plays it, or plays silence. Compare with the editor's verdict (`md7Playable`, `validate.ts`) | extensible: assignable, silent. 24-bit, float, 8-bit, fmt after data, empty, 6 channels, not a WAV: refused or silent. Path over 95: won't load. Duplicate slot: last wins. Slot 400: skipped. Stale `.tmp`: ignored | every validation rule; testing §6 #3                                      |
| C4  | `oversizedManifestCard()`                                                                                                                                                                                                     | boots with no slots (ref 06 §6)                                                                                                                                                                                      | the `manifest.too-large` rule                                             |
| C5  | Listing: the 40-file folder from S2. Which 32 show, in what order? Then the same folder after Finder has written `._` files into it                                                                                           | the first 32 in directory order; dot files hidden. Unknown whether hidden files count towards the 32                                                                                                                 | the listing rules, and whether macOS clutter costs entries; testing §6 #7 |
| C6  | Trim: the ruler WAV with start and end set in the editor. Record the output, count the clicks. Also `end = 0`, `end` past the end, and `start ≥ end`                                                                          | starts and stops on the frames written; `end = 0` plays to the end (ref 06 §6)                                                                                                                                       | trim semantics; testing §6 #6                                             |
| C7  | Pitch: the 1 kHz sines at `base_note` 72, 48 and 60 with `fine_cents` +50. Measure the recorded frequency                                                                                                                     | 72 → 2 kHz (it's a transpose, not a root note), 48 → 500 Hz, +50 cents → about 1 029 Hz (ref 06 §6)                                                                                                                  | pitch semantics; testing §6 #6                                            |
| C8  | The 44.1 kHz and 48 kHz sines on two keys, untransposed                                                                                                                                                                       | both 1 kHz; no audible difference (ref 06 §4)                                                                                                                                                                        | spec §12 Q3: keep 44.1 kHz files or convert                               |
| C9  | Slot format fields: assign a file on the device, then compare the record the device writes with the one the editor wrote for the same file                                                                                    | identical `sample_rate_hz`, `channels`, `frames`, `duration_ms` (ref 06 §6)                                                                                                                                          | the editor's measured fields                                              |
| C10 | Patch sampler: the files just under and over 524 288 frames, armed as a patch                                                                                                                                                 | the longer one refused or cut (ref 06 §4)                                                                                                                                                                            | the `slot.too-long-for-patch-sampler` rule                                |
| C11 | Stereo: the left/right tone file on headphones                                                                                                                                                                                | plays in stereo (ref 06 §4)                                                                                                                                                                                          | stereo handling in import                                                 |
| C12 | A full card: 102 slots, 13 keys, folders spilled to `samples-2/`… by batch import. Boot time and browse speed                                                                                                                 | works; manifest under 64 KB                                                                                                                                                                                          | the spill and limits at scale                                             |
| C13 | Sliced loop: slice a loop into a kit in the Library, apply, play the keys                                                                                                                                                     | each key plays one hit, no clicks at the edges                                                                                                                                                                       | loop slicing end to end                                                   |
| C14 | A Set from a zip, applied to the card                                                                                                                                                                                         | plays like the original                                                                                                                                                                                              | set zip import end to end                                                 |
| C15 | The same tests on an exFAT card                                                                                                                                                                                               | mounts (ref 06 §2)                                                                                                                                                                                                   | whether the app can stop recommending FAT32 only                          |
| C16 | Swap the card with the unit on, without rebooting                                                                                                                                                                             | the old card's state stays until reboot (ref 06 §2)                                                                                                                                                                  | help text: "power off before changing the card"                           |

## 7. Phase D: card, device to editor (about 45 minutes)

| #   | Check                                                                                      | Expected (ref)                                                                       | If it differs                                             |
| --- | ------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------ | --------------------------------------------------------- |
| D1  | On the device: assign slots, change trims, tuning and the kit. Open the card in the editor | the editor shows exactly what the device shows                                       | fix `parse.ts`; keep the manifest as a fixture            |
| D2  | Apply a Set, change one key on the device, reopen the card in the editor                   | the apply dialog reports the card changed (`plan-apply.ts` drift)                    | fix the drift check                                       |
| D3  | Any editor-only keys in the manifest after the device rewrites it                          | dropped (ref 06 §6); the editor writes none, so nothing is lost                      | if anything is lost, it's a bug in what the editor writes |
| D4  | Mic take, if a USB microphone is to hand (USB audio role, ref 06 §7)                       | `MIC_TAKE_NN.WAV` in the root, likely corrupt (bug 4); the editor lists it and warns | adjust the mic-take warning                               |

## 8. Phase P: patches (about 30 minutes)

| #   | Check                                                                                                                                              | Expected (ref)                                                     | If it differs                                |
| --- | -------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------ | -------------------------------------------- |
| P1  | From patch 0, turn M0 a counted number of clicks: 10, to 127→128 (Juno to DX7), 256, 257, 258 (first user slot), the last user slot. Does it wrap? | one patch per click, so clicks = index (`discClicksFromZero`, WP5) | fix `search.ts` and the "disc position" text |
| P2  | Patch names on the device against the Patches screen, including how long names are cut                                                             | the same names (ref 05 Appendix A)                                 | regenerate `factory.ts`                      |
| P3  | User patches 258+ in the device's list against the Patches screen's user rows, after C12                                                           | same order and names                                               | fix `use-slots`                              |
| P4  | Free Play: change ADSR on a DX7 patch and listen to whether only the first envelope changes                                                        | unverified (ref 08, under "Unverified")                            | correct ref 08                               |

## 9. Phase A: accessibility with real input (about 20 minutes)

| #   | Check                                                                      | Expected                                             | If it differs                         |
| --- | -------------------------------------------------------------------------- | ---------------------------------------------------- | ------------------------------------- |
| A1  | VoiceOver on, play fast chords and run the sequencer with the monitor open | announcements stay usable, not a flood of every note | throttle or summarise the live region |
| A2  | Connect and disconnect the device with VoiceOver on                        | each state change is announced once                  | fix the status region                 |
| A3  | Keyboard only: open a card, apply a Set, eject guidance                    | every step works without a mouse                     | fix and add a rendered test           |

## 10. Phase F: firmware findings and the console (optional, about an hour)

These don't change the editor much, but confirm the bug list in ref 09 for the upstream issue
([moriarty486/md7_sound_engine_amy#1](https://github.com/moriarty486/md7_sound_engine_amy/issues/1)).
Bugs 1, 4, 10 (16-bit extensible) and 11 are already fixed on the sound engine's `main`
([`../upstream/firmware-progress.md`](../upstream/firmware-progress.md)): on a unit flashed from
`main`, check that they are gone instead.

| #   | Check                                                                                                              | Ref 09 bug  |
| --- | ------------------------------------------------------------------------------------------------------------------ | ----------- |
| F1  | Pitch bend in Free Play: bend fully and measure. A ×12 error would bend by octaves                                 | 3           |
| F2  | Set M1 to "Clicks 24" on the MIDI page: does it spin freely?                                                       | 7           |
| F3  | Reverb and echo settings: any audible effect?                                                                      | 2           |
| F4  | Settings AUX LED hints against the rows                                                                            | 9           |
| F5  | Board A console from `screen`: try `sl`, `bs?`, `tms`, `mem`, `cap`. Note which replies are stable enough to parse | (ref 02 §6) |

F5 feeds a later decision about a read-only device panel over Web Serial. That would need
`public/_headers` and `src/test/security-headers.test.ts` to change, so try it from a terminal or
DevTools first, and commit nothing for it during the pass.

## 11. Results

Fill in as you go. Verdict: pass, differs, or not run.

| #   | Verdict | Notes |
| --- | ------- | ----- |
| B1  |         |       |
| B2  |         |       |
| B3  |         |       |
| B4  |         |       |
| M1  |         |       |
| M2  |         |       |
| M3  |         |       |
| M4  |         |       |
| M5  |         |       |
| M6  |         |       |
| M7  |         |       |
| M8  |         |       |
| M9  |         |       |
| M10 |         |       |
| M11 |         |       |
| M12 |         |       |
| M13 |         |       |
| M14 |         |       |
| C1  |         |       |
| C2  |         |       |
| C3  |         |       |
| C4  |         |       |
| C5  |         |       |
| C6  |         |       |
| C7  |         |       |
| C8  |         |       |
| C9  |         |       |
| C10 |         |       |
| C11 |         |       |
| C12 |         |       |
| C13 |         |       |
| C14 |         |       |
| C15 |         |       |
| C16 |         |       |
| D1  |         |       |
| D2  |         |       |
| D3  |         |       |
| D4  |         |       |
| P1  |         |       |
| P2  |         |       |
| P3  |         |       |
| P4  |         |       |
| A1  |         |       |
| A2  |         |       |
| A3  |         |       |
| F1  |         |       |
| F2  |         |       |
| F3  |         |       |
| F4  |         |       |
| F5  |         |       |

## 12. Order of the sessions

1. **First evening (about 2 hours):** B1–B4, M1–M5, then C1 and C2. These answer the two open
   boot questions and confirm the transport, which is what most of the app rests on.
2. **Second session (about 3 hours):** the rest of phase C, then D.
3. **Third session (about 1.5 hours):** M6–M14, P, A, and F if there's time.

## 13. After the pass

- Replace or extend the synthetic streams in `src/lib/midi/fixtures.ts` with the captures, and
  correct `VirtualMd7` where it differed. The fakes stay as the test doubles (testing.md).
- Add the firmware-written manifests (B4, D1) as card fixtures and conformance inputs.
- Answer `v1-spec.md` §12 Q1–Q3 and record the boot behaviour in ref 06 §8.
- Fix each rule that differed, each with a test that names the check (for example "C5: hidden
  files count towards the 32").
- Turn the emulator off by default (`src/lib/device/load-device.ts`); keep `?emulator=1`.
- Update the in-app help where a check changed the advice: card format, power off before swapping
  cards, BLE pairing, what CC7 does.
- Update `ACCESSIBILITY.md` if A1–A3 changed how the monitor behaves.
- Post the confirmed firmware bugs (F1–F4, M3, D4) on the upstream issue. M7 and C3's
  extensible result only need posting if the unit's firmware predates [sound engine #2](https://github.com/moriarty486/md7_sound_engine_amy/pull/2).
- Mark testing.md §6 and unblocked-work.md's "Needs the unit" as done.
