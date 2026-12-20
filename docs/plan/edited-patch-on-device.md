# Playing an edited patch on the MD-7

Status: proposal, 2026-12-20. Nothing here is built or tried on a unit. Firmware facts were read from
the `main` branches of `md7_sound_engine_amy` (`b764e83`, "engine" below) and `md7_display`
(`3722ce7d`, "display") on this date.

## 1. Goal

Change a Juno-106 or DX7 patch in the editor and hear the change on the MD-7, from its own keys and
outputs, over the USB cable. No SD card is needed. The edit lasts until the MD-7 is switched off.

Keeping edits on the MD-7 itself is a second step (§8). It isn't needed for this one.

## 2. Short answer

It's feasible, and mostly on Board C. The MD-7 already has the cable protocol, and its synth already
takes the text form of a patch that the editor generates. What's missing is a command to receive one
and the code to check and load it.

- **Firmware**: one pull request to the sound engine. Board A can stay as it is.
- **Editor**: one new command, a sender, and a change to when Play goes to the MD-7.
- **Main risk**: AMY, the synth library, trusts the text it's given. Every patch must be checked
  before AMY sees it (§5).

## 3. What's there today

| Fact                                                                                    | Where                                                   |
| --------------------------------------------------------------------------------------- | ------------------------------------------------------- |
| A patch change loads factory patch _n_ on the melodic synth with 4 voices               | engine `main/amy_bridge.cpp:2405-2469`                  |
| Board C owns SysEx and answers some commands itself. Messages are at most 512 bytes     | engine `main/md7_sysex.c:85-126`, `main/md7_sysex.h:21` |
| Commands `03`–`1F` go to Board A; the card commands stop at `2B`                        | engine `main/md7_sysex.c:159`, `main/md7_sysex.h:31-45` |
| All notes off frees the voices and loads the last factory patch again                   | engine `main/amy_bridge.cpp:2522-2533`                  |
| Entering Free Play sends the patch number again                                         | display `main/modes/mode_freeplay.c:1136-1141`          |
| Choosing the patch that's already chosen sends nothing                                  | display `main/modes/mode_freeplay.c:1843`               |
| The editor makes the same text as the firmware's table for all 256 Juno and DX7 patches | `junoToAmy`, `dx7ToAmy` in `src/lib/patches/`           |

Sizes, measured with the editor's converters. The edited figures are the longest of 20,000 random
edits of each kind:

| Patch    | Oscillators per voice | Factory text  | Longest edit |
| -------- | --------------------- | ------------- | ------------ |
| Juno-106 | 6                     | 243–292 bytes | 315 bytes    |
| DX7      | 8                     | 480–681 bytes | 688 bytes    |

So a Juno patch fits one message and a DX7 patch needs two. At the 120–160 KB/s measured over USB
([sysex-sync.md](sysex-sync.md) §4.4), sending either takes under 10 ms.

## 4. Proposed design

### 4.1 An edit stands in for its factory patch

Board C remembers one edit: the factory patch number it's based on, and its text. Whenever that
number is loaded, Board C loads the edit instead. One rule then covers most cases:

| What happens                                        | Result                                                            |
| --------------------------------------------------- | ----------------------------------------------------------------- |
| All notes off, or leaving Free Play and coming back | The edit is loaded again                                          |
| Another patch is chosen on the MD-7                 | That patch plays. Going back brings the edit back                 |
| The editor sends an edit of another patch           | It replaces the first                                             |
| Reset to factory in the editor                      | `PATCH_CLEAR`, and the factory patch is loaded                    |
| Power off                                           | The edit is gone. The editor sends it again when it's next needed |

Board A isn't told, so its screen keeps the factory name and number. The sequencer's tracks load
factory patches separately (engine `main/amy_bridge.cpp:1875-1882`) and wouldn't play the edit.

### 4.2 Commands

| Cmd  | Name          | Request                                                                                                  | Reply after status   |
| ---- | ------------- | -------------------------------------------------------------------------------------------------------- | -------------------- |
| `2C` | `PATCH_WRITE` | `u14` factory patch (0–255), `u14` total length, `u14` offset, then ASCII text to the end of the message | `u14` bytes received |
| `2D` | `PATCH_CLEAR` | —                                                                                                        | —                    |

- Parts go in order from offset 0. A part at offset 0 starts again. Any other gap is
  `out-of-order`. The edit is checked and used only when the last part arrives, so a half-sent one
  changes nothing.
- The total length is capped at 1,024 bytes, half as much again as the longest edit seen.
- A failed check is `bad-format`, and during a card sync the answer is `busy`. Both keep the edit
  already there.
- Capability bit 6 in `HELLO` says the firmware has these. Without it, the editor works as now.
- The numbers have to be below `30`: a reply is the command plus `40`, and `70` up are notices.
- If the edited patch is the one loaded, it's heard at once. Otherwise it waits until it's chosen,
  which the editor does with the patch parameter it already sets.

### 4.3 Why send text and not the Juno or DX7 bytes

The original bytes are far smaller (18 and 156) and safe by nature, but Board C would need both
converters written again in C and kept in step with the editor's. Sending text needs only a checker.
The bytes are the better choice if the owner would rather not accept synth text over USB at all.

## 5. Firmware work

### 5.1 Check the text

The parser is built for trusted text. Some letters restart the synth, reset its clock or start a
file transfer (engine `main/amy/parse.c:746-766`, `787-789`), and an envelope list is copied into a
256-byte buffer with no length check (`main/amy/parse.c:184-193`, `674-685`). So a new module with no
hardware dependencies, tested in `test/host`, accepts only what the converters produce:

- **Letters**: `v w a A b B c d f F G I k L m o O P R x Z`, and nothing else.
- **Characters**: those letters, digits, comma, full stop and minus.
- **Oscillators**: 0–5 for a Juno patch and 0–7 for a DX7 patch, in `v` and in every field that points
  at another oscillator (`c`, `L`, `O`).
- **Values**: a range for each field, a limit on how many numbers a list holds, and a limit on its
  length well under 256.
- **Shape**: each command ends in `Z` and is shorter than 256 bytes, with at most 24 commands.
  (Factory patches use up to 14, and the longest command seen was 114 bytes.)

### 5.2 Load it

**Don't use AMY's stored user patches** (numbers 1024 and up), though they look made for this. Every
Juno patch also sets EQ and chorus. AMY records those against a bus number, held in the same field
as the oscillator number. Loading a stored patch adds each voice's first oscillator to that field
(`main/amy/patches.c:143-158`), and the result is used to index an array of five buses
(`main/amy/amy.c:1403-1419`, `main/amy/amy.h:116`). From reading the code, a stored Juno edit could
write outside that array and crash. Factory patches avoid this because their text is parsed afresh
for each voice.

Instead, Board C keeps the checked text and, in `sound_fx_apply`:

1. allocates 4 blank voices of 6 or 8 oscillators, the same as the factory patch uses;
2. sends each command to that synth, which AMY copies to every voice (`main/amy/patches.c:1070-1088`)
   and sends EQ and chorus to the synth's own bus (`1043-1054`).

This is the way the Free Play controls already reach the voices. It also leaves user patch 1024 to
the sample player that uses it.

### 5.3 Run it on the right task

SysEx is handled on the MIDI input task (8 KB stack, priority 5), while patch changes run on the
task that listens to Board A (20 KB stack, priority 3). AMY locks its event queue
(`main/amy/amy.c:504-521`), but I found no lock around its voice tables. Two patch loads at once
could corrupt them. The MIDI task should check and store the text, then hand the load to the
listening task, or both should take one new lock.

### 5.4 Tests and spec

`doc/sysex_implementation.md` gets the two commands with example bytes, shared with the editor's
tests. Host tests cover the checker with every factory patch, with hostile text, and with parts that
are missing, repeated or too long.

## 6. Editor work

- **Protocol**: the two commands in `src/lib/sysex/protocol.ts`, capability bit 6 in `session.ts`,
  and support in the fake MD-7, so it can be built and tested before the firmware exists.
- **Sending**: while the MD-7 is the output, send the edit when its patch is shown or played. While a
  control moves, send the latest version a few times a second at most, then once when it stops.
- **Play**: with the capability, Play and the keyboard use the MD-7 for edited patches too.
  `patches-screen.tsx` sends them to the browser today.
- **Reset to factory** sends `PATCH_CLEAR`.
- **Reconnecting**: assume the edit is gone and send it again.
- **Wording**: say where the edit is, for example "Playing on your MD-7 until it's switched off."

## 7. Risks and what to try on a unit

| Risk                                                                                                                            | What to try                                                                                                           |
| ------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| Reloading voices cuts held notes while a control moves                                                                          | Hold a chord and move the filter. If it's rough, send only the changed commands to the voices already playing         |
| Free Play's own controls sit on top of every patch. Once touched they stay on, so an edited filter or envelope may not be heard | Edit a filter before and after touching the MD-7's cutoff. The editor may need to say so                              |
| Those controls write each voice's first envelope. On a DX7 patch that may be pitch, not volume                                  | Move attack on a DX7 factory patch, which is worth knowing anyway                                                     |
| A heavy edit overloads the synth                                                                                                | Hold 4 notes on the busiest DX7 edit and watch for dropouts. The oscillator count is no higher than a factory patch's |
| The MD-7 sounds different from the browser                                                                                      | Compare a few edits by ear on both                                                                                    |

Also try: changing patch on the MD-7 and back, stopping all notes, changing mode and back, a card sync
with an edit loaded, unplugging between the two parts, and a power cycle.

## 8. Step 2, later: keeping edits on the MD-7

Once step 1 works, an edit can be saved in Board C's flash or on the SD card and loaded at start-up.
The text is small: even 100 edits are under 70 KB. The harder questions are on the device: whether
edits get their own numbers in the patch browser or replace factory ones, and how the screen marks
them. Those need Board A changes and the owner's view.

## 9. Order of work

| #   | Package                                       | Repo                | Size   | Needs |
| --- | --------------------------------------------- | ------------------- | ------ | ----- |
| 1   | Agree the approach (§10) and the spec text    | sound engine `doc/` | Small  | —     |
| 2   | Checker and host tests                        | sound engine        | Medium | 1     |
| 3   | Receive, load, stand in for the factory patch | sound engine        | Medium | 2     |
| 4   | Editor protocol, sender and fake MD-7         | this one            | Medium | 1     |
| 5   | Hardware tests (§7)                           | —                   | Small  | 3, 4  |

As with earlier firmware work, we write the pull requests and the owner reviews and merges them.
Users get it only when the owner releases firmware.

## 10. Decisions

For the owner:

1. Is accepting checked synth text over USB all right, or should it be the original bytes (§4.3)?
2. Should an edit stand in for its factory patch (§4.1), or have a number of its own?

For us:

3. Is an edit that disappears at power-off worth shipping alone, or only together with step 2?
   Suggested: build step 1 and try it on a unit before deciding.
4. Should the MD-7's screen show that a patch is edited? Suggested: not in step 1.
