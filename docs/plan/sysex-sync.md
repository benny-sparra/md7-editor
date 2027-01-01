# SysEx: two-way editing, card sync and screen mirror

Status: proposal, 2026-12-14. Builds on [sets.md](sets.md) (Sets, Library, On device) and the
sound engine's `doc/midi_implementation.md` (the CC map, Phases 1–2). Firmware facts are from
`docs/reference/` and the firmware `main` branches as of this date.

## 1. Goal

1. **Two-way editing.** Any setting the editor shows can be changed from the editor or the MD-7,
   and the other side updates within a moment.
2. **Sync.** "Send this set to my MD-7" over the USB cable: no card reader, no File System
   Access, only the changes sent.
3. **Sets stay the frame.** A set is still "everything one SD card holds". The user keeps many
   sets and switches between them quickly, from the editor or on the device itself.
4. **Screen mirror.** The MD-7's screen appears live in the editor over the same MIDI connection,
   with no second cable, port or permission (§7).

## 2. Where we are

| Piece                    | Today                                                                                                                                                                                                                                                                  |
| ------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| MIDI in                  | Board C parses USB and BLE MIDI and forwards channel messages to Board A (`CMD_MIDI_IN`). Free Play and Beat & Sampler act on them. Tested on hardware                                                                                                                 |
| Read-back                | CC119 dump and live echo of the Free Play sound CCs and patch (Phase 2, PRs open 2026-12-11)                                                                                                                                                                           |
| SysEx                    | Board C answers Device Inquiry only. Its parser drops SysEx over **64 bytes** (`midi_in_parse.h:32`). Everything else is ignored                                                                                                                                       |
| SD card                  | Owned by **Board C**: mounted once at boot, no hot-plug. Board C reads and writes `load_info.json` (`load_info.c`); Board A reads slots and kit from C over UART and caches names at boot (`SLOT_LIST`)                                                                |
| Settings                 | Board A NVS (`synth`, `md7midi`) and Board C NVS (`md7_midi`, `system`). Reachable only from the device UI                                                                                                                                                             |
| Editor                   | Web MIDI with `sysex: false`. Sets apply to a card folder through `planApply`/`applyPlan` over the `CardStore` interface (`src/lib/card/card-store.ts`). Sending only changes, matched by content hash, already works for folders                                      |
| Constraint: the USB port | The Data port is a MIDI device only while USB MIDI is on. USB Audio host mode turns it into a host; BLE and USB MIDI are mutually exclusive; toggling either reboots Board C (ref 05 §9–10). Sync needs USB MIDI on. BLE is too slow for audio and stays settings-only |

## 3. Design in one paragraph

Add one **MD-7 SysEx protocol**, answered by Board C. Board C handles file and card commands
itself, since it owns the SD card. Everything else (parameters, settings, patterns) it tunnels to
Board A over one new UART command pair, and tunnels Board A's replies and change notices back to
the host. In the editor, the device becomes a **`CardStore` adapter** (`DeviceCardStore`), so the
existing sync (`planApply`, `applyPlan`, `importCard`) works over USB with no new sync logic, and
On device (sets.md §5) is a set built from the device's read-back. The CC map stays for DAWs; SysEx
is the editor's full-fidelity channel.

## 4. The protocol

A spec document in the sound engine repo (`doc/sysex_implementation.md`, the same route as #5),
reviewed by the owner before any code. It carries **golden byte vectors** that both the firmware
host tests (`test/host`) and the editor's unit tests check, so the two sides can't drift.

### 4.1 Framing

```
F0 7D 4D 37 <proto> <seq> <cmd> <payload…> F7
```

- `7D` is MIDI's non-commercial ID, already used by the Identity Reply. If Mach Devices registers
  a manufacturer ID, only these bytes change.
- `4D 37` ("M7") guards against other `7D` devices. `<proto>` is the protocol version. `<seq>`
  (0–127) pairs each reply with its request.
- Every request gets exactly one reply: `ACK`, `NAK <code>` or data. Unsolicited notices use
  `seq 0`.
- Binary payloads use 8-to-7 packing (7 data bytes per 8 MIDI bytes), with a CRC-32 per chunk.

### 4.2 Commands

| Group   | Command                                                                      | Handled by   | Purpose                                                                                                                                                       |
| ------- | ---------------------------------------------------------------------------- | ------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Session | `HELLO` → versions of A, B, C + capability bits                              | C (asks A)   | The editor enables only what this firmware supports. Replaces guessing from the version number                                                                |
| Params  | `PARAM_GET`, `PARAM_SET`, `PARAM_DUMP <page>`                                | A via tunnel | Address = page + id, value = signed 14-bit. One table covers sound, settings, MIDI config, FX                                                                 |
| Params  | `PARAM_CHANGED` (notice)                                                     | A via tunnel | Sent when a value changes on the device. Not echoed to the host that set it                                                                                   |
| Screen  | `SCREEN_SUBSCRIBE <on/off>`, `SCREEN_STATE` (notice), `SCREEN_TILE` (notice) | A via tunnel | The mirror (§7): mode, page and on-screen text, plus changed screen areas as compressed tiles                                                                 |
| Card    | `CARD_INFO` → free/total space, card serial, label                           | C            | Identifies the card, so the editor knows which sets live on it                                                                                                |
| Card    | `LIST <dir>` → name, size, mtime                                             | C            |                                                                                                                                                               |
| Card    | `HASH <path>` → SHA-256                                                      | C            | ESP32-S3 has hardware SHA. Answers sets.md §9: matching by content, not by size                                                                               |
| Card    | `READ <path> <offset> <len>`                                                 | C            | Read-back of manifests and mic takes                                                                                                                          |
| Card    | `WRITE_BEGIN <path> <size> <sha256>`, `WRITE_CHUNK <n>`, `WRITE_END`         | C            | Writes to `<path>.part`, checks the hash, then renames. A cancelled transfer leaves nothing                                                                   |
| Card    | `DELETE <path>`, `RENAME <from> <to>`                                        | C            | `RENAME` is the atomic manifest save `applyPlan` already uses                                                                                                 |
| Card    | `SYNC_BEGIN`, `SYNC_END`                                                     | C, tells A   | Begin: stop sample playback, close banks, show "Syncing…". End: re-read the manifest, Board A refreshes slot names and kit. One reload per sync, not per file |
| Card    | `CARD_CHANGED` (notice)                                                      | C            | Sent when the device itself writes the card (kit edit, trim, mic take), so drift shows at once                                                                |

### 4.3 Rules the firmware enforces (untrusted input)

- Paths go through `rel_path_ok`: no `..`, no absolute paths, root and `SETS/` only, 8.3-safe names.
- Writes refuse when free space would drop under a reserve; `WRITE_BEGIN` checks size first.
- Card commands other than `LIST`, `HASH`, `READ`, `CARD_INFO` only work between `SYNC_BEGIN`
  and `SYNC_END`, which the device shows on screen and the user can cancel with a key.
- The SysEx buffer grows from 64 bytes to one chunk (say 512 bytes packed), statically allocated.

### 4.4 Speed

Measured on the unit on 2026-12-14 (F1, from a Mac over CoreMIDI, 384-byte chunks, 3 MB a run,
no errors in any run):

| Requests in flight | Device → host | Host → device RAM | Host → device SD |
| ------------------ | ------------- | ----------------- | ---------------- |
| 1                  | 99 KB/s       | 108 KB/s          | 70 KB/s          |
| 2                  | 126 KB/s      | 160 KB/s          | 121 KB/s         |
| 4                  | 126 KB/s      | 162 KB/s          | 128 KB/s         |

`PING` round trip: 0.6 ms median, 2 ms worst. So SysEx is fast enough and we stay on it: a 20 MB
set takes about 2½ minutes the first time and seconds after that, since only changes go. The
editor keeps 2–4 `WRITE_CHUNK`s in flight; more gains nothing.

The spike found one firmware bug to carry into F2: reading TinyUSB's MIDI FIFO from another task
loses a few event packets in about one long message in 2000, because the OUT endpoint can be
re-armed before TinyUSB has copied the last packet out. Board C now drains it in TinyUSB's own
task. Later, if first syncs feel slow: the link is at about a quarter of USB MIDI's ceiling (~650 KB/s
after packing), probably because TinyUSB's MIDI FIFOs on Board C are one 64-byte packet. Raising
them to 512 bytes (a local copy of `esp_tinyusb`) is the cheap first try; a USB mass-storage mode is
the fallback. Deferred on 2026-12-14: working but slow is fine for now. Still unmeasured: audio while a transfer runs (`SYNC_BEGIN` stops playback anyway), Windows
and Chrome's own Web MIDI path.

## 5. Sets and the card: many sets, quick switching

Sync makes switching cheap, because samples are matched by hash. Going further, one SD card can
hold several sets at once:

```
/load_info.json          the active set (what today's firmware reads, unchanged)
/*.WAV                   one shared sample pool for every set on the card
/SETS/<id>.json          each set's manifest, plus its name and id
/SETS/active             the id of the active set
```

- **Samples are shared on the card**, as they are in the Library: same bytes, one file. A card
  can carry ten kits for little more than their unique samples.
- **Switching a set** = copy `SETS/<id>.json` over `load_info.json` and reload. Near instant.
  From the editor it is a manifest-only sync. On the device it needs a small
  **Sets menu** (firmware, Board A) listing `SETS/`.
- **Old firmware still works**: it sees one ordinary card. Through File System Access, the editor
  can write this layout today, before any SysEx exists, which gives "many sets on one card" now.
- **Limit: the device lists only 32 files.** Board C answers a folder listing with at most 32
  entries (`SD_LIST_MAX_ENTRIES`, `sd_card_bridge.h:22`; `uart_slave_c.c:858-862`), so the WAV
  loader (AUX1) shows only the first 32 files in the root. Two or three sets sharing the pool pass
  that quickly. Samples already in slots still load, since the device opens them by name, but
  loading by hand on the device can't reach the rest. Firmware package FL fixes this, and it
  should land **before multi-set cards are released** (#127).

In the editor:

- The header's set switcher gains "on this MD-7" and "on this card" markers.
- A set's card status becomes: _Not on a card_, _On card, active_, _On card_, _On card, changed_.
- On device (sets.md §5) is the active set as read back, with drift shown against the set it came
  from: **Update set**, **Save as new set**, **Revert device**.
- Patch and sound settings join the set later, once Board A can store them per set (§6, F6).

## 6. Two-way parameter editing

- One parameter table in `src/lib/params/` gains SysEx addresses beside the CC numbers. The
  same table generates the firmware's C header, or is checked against it in the conformance
  harness, so the address map has one source.
- Pages, in order of value: Free Play sound (all modes, not just Free Play), Settings and MIDI
  config, per-mode volumes, Beat & Sampler slot trim and tune, then FX and the sequencer as the
  firmware gains them (ref 09, "Firmware prerequisites").
- On connect: `HELLO`, then `PARAM_DUMP` for each page shown. After that, `PARAM_CHANGED`
  notices keep the editor live; no polling.
- Settings that reboot Board C (USB MIDI, USB Audio) are shown but need a confirm, and the editor
  reconnects afterwards.
- This finally lights up the parked Sound, Effects and Settings screens
  ([gated-tabs.md](gated-tabs.md)).

## 7. Screen mirror

The earlier mirror read Board A's debug console over a second USB port (`tre`). It has been removed
(2026-12-11) because a second cable and Web Serial are clumsy, and debug commands change between
builds. Over SysEx, the mirror uses the same connection as everything else.

### 7.1 The numbers

- The screen is 428 × 142 pixels in 16-bit colour (ref 01; LVGL with `LV_COLOR_DEPTH_16`). A full
  frame is about **119 KB**.
- Frames are drawn on **Board A** but leave through **Board C**. The A↔C link is a UART at
  460 800 baud, about **46 KB/s**, which also carries every key, note and parameter. A raw frame
  would take over 2.5 s to cross, so sending whole frames is out.

### 7.2 What is sent

Two streams, both sent only while a host has asked for them (`SCREEN_SUBSCRIBE`) and switched off
again when the host disconnects or stops answering:

1. **Screen state** (`SCREEN_STATE`): mode, page, the highlighted item and the text on screen, sent
   when they change. It is tiny and arrives at once. The editor uses it to show where the MD-7 is,
   to follow along in the MD-7 Screen window, and as the **text alternative** for the picture
   (screen readers can't read pixels, so WCAG needs this anyway).
2. **Pixels** (`SCREEN_TILE`): Board A's LVGL flush callback (`app_flush_cb`,
   `synthesizer_app.c:3017`) already receives each redrawn area. A hook copies that area into a
   tile, which is:
   - converted to a palette of up to 16 colours, since the UI uses few (4 bits per pixel instead of
     16), with an escape to full colour for areas that need it;
   - run-length encoded, which suits flat UI;
   - merged with newer redraws of the same area if it hasn't been sent yet, so a busy screen falls
     behind gracefully instead of queuing.

   A full redraw should then cost a few KB instead of 119 KB (to be measured in F6). The stream is capped at a share of the
   UART (for example 15 KB/s) and pauses during a card sync.

The editor draws tiles onto a `<canvas>` at the screen's size, scaled to fit, and asks for a full
frame (`SCREEN_SUBSCRIBE` again) after a gap or a dropped tile, so it heals by itself.

### 7.3 Drawn by the editor instead (2026-12-18)

On the unit, pixels worked but felt slow: 0.66 s for a whole screen, and the mode menu's gliding
bar kept the stream at its cap for seconds. So the MD-7 now sends the objects LVGL draws (boxes,
labels, lines, arcs and bars), then only those that change, and the editor draws them
(`src/lib/screen/objects.ts`, `ScreenView`). The same cap and quiet rules apply.

Measured on the unit: 0.22 s for the Drum Looper, the largest page (3.1 KB), 342 bytes for each of
its steps, and no change in the device's own redraw rate. The text uses the editor's font, and
images and the mic page's level meter aren't sent.

It travels as `SCREEN_TILE` format 3, asked for with bit 2 of `SCREEN_SUBSCRIBE`. Pixels stay as
the fallback for firmware that refuses it, and for a list the editor can't read.

If Board A restarts alone it forgets the subscription while USB stays connected, so after 5 s
without a notice the editor subscribes again. On a screen that isn't changing that costs one object
list, 1.5 to 3 KB, every 5 s.

### 7.4 One window, and switching mode (2026-12-18)

The mirror and the guide are one window, the **MD-7 Screen**. It goes live by itself when an MD-7 is
on USB and shows an example otherwise; Show help puts the guide's markers on either. Picking a mode
in its list sends `MODE_SET` (`0x19`, one mode number), which Board A answers and then acts on as
releasing Fn does. It refuses with `busy` while its Fn menu, a card sync, calibration or diagnostics
is running. Board C forwards the command unread, so only Board A changes. Firmware without it answers
`unknown-command`, and the window shows an example with a way back to the live screen.

### 7.5 Changing things on the picture (2026-12-28)

The live Free Play page can be used from the editor: its six dials, volume, sound and octave have
controls over them (`src/components/screen/free-play-controls.tsx`). They set the parameters of §6
on the mirror's session, so no firmware changes, and the MD-7 redraws the page itself. The help
notes find each place, so the controls show only while the notes are off.
MIDI / USB and Settings work the same way (`row-controls.tsx`), a control over each row found by the
name the MD-7 draws: all seven MIDI rows, and USB-Audio, Dual Out and LED Bright. Disc Notch Zero,
Diagnostics, Firmware and MIDI Clock have no parameter, so they are only pictured. The two changes
that restart Board C without the editor (USB MIDI off, USB audio on) are asked about first.

The Drum Looper has parameter page 4, which needs new Board A firmware (merged 2026-12-30, not
released yet; Board C passes it on as it is). It has 47 values: 16 steps, each a bit per voice;
playing; tempo; a sound, volume, pan and pitch for each of the seven voices; and swing, which came
later (md7_display pull request 14, merged 2027-01-01, not released yet), so the editor shows it
only when the page has it. The MD-7 takes them only while it shows the Drum Looper, since entering
the mode loads its saved state, and keeps all but the steps to itself while its sound menu is open.
The page has no capability bit: Board C would have to pass a new one on. The editor asks for it, and
`not-found` means older firmware, which leaves the page to look at (`drum-looper-controls.tsx`). The
step the loop is on follows the disc, so it isn't a parameter. Beat & Sampler, the Sequencer and the
Turntable have no parameters yet.

### 7.6 What could change it

- If F1 shows the UART is the limit, Board A and C can raise the link speed (the ESP32-S3 UART
  goes well past 2 Mbaud over short traces). That is a protocol change for both boards and needs
  the owner's agreement.
- Board A's RAM: a tile buffer and the palette step are small, but they run inside the LVGL flush,
  which must stay fast. The copy happens there; encoding happens in a low-priority task.

## 8. Work packages

Firmware packages are PRs to the firmware repos; the owner merges them
(see [firmware-progress.md](../upstream/firmware-progress.md)). Protocol constants go into
`md7_protocol` first, as before.

| #   | Package                                                                                                                                                                                                                                                                                                                                                                                        | Repo                            | Needs    |
| --- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------- | -------- |
| FL  | File list past 32 entries ([protocol #3](https://github.com/moriarty486/md7_protocol/pull/3), [sound engine #10](https://github.com/moriarty486/md7_sound_engine_amy/pull/10), [display #4](https://github.com/moriarty486/md7_display/pull/4)): page the `SD_LIST` reply (offset + count) so the loader scrolls through every WAV; then, optionally, list only the active set's samples first | sound engine, display, protocol | —        |
| P0  | Protocol spec with golden vectors; owner review ([sound engine #9](https://github.com/moriarty486/md7_sound_engine_amy/pull/9))                                                                                                                                                                                                                                                                | sound engine `doc/`             | —        |
| F1  | Spike: SysEx framing, 512-byte buffer, `HELLO`, raw chunk echo; **measure throughput** on the unit. Done: 120–160 KB/s (§4.4), [sound engine #11](https://github.com/moriarty486/md7_sound_engine_amy/pull/11)                                                                                                                                                                                 | sound engine                    | P0 draft |
| F2  | Card commands: `CARD_INFO`, `LIST`, `HASH`, `READ`, `WRITE_*`, `DELETE`, `RENAME`, `SYNC_*`, `CARD_CHANGED`. Done, passed on the unit: [sound engine #13](https://github.com/moriarty486/md7_sound_engine_amy/pull/13)                                                                                                                                                                         | sound engine, protocol          | F1       |
| F3  | UART tunnel `CMD_HOST_REQ`/`CMD_HOST_RSP`; reload slots and kit on `SYNC_END`; "Syncing…" screen. Done, passed on the unit: [protocol #4](https://github.com/moriarty486/md7_protocol/pull/4), [sound engine #12](https://github.com/moriarty486/md7_sound_engine_amy/pull/12), [display #5](https://github.com/moriarty486/md7_display/pull/5)                                                | protocol, display, sound eng.   | F1       |
| F4  | Params over the tunnel: table, `GET`/`SET`/`DUMP`, `PARAM_CHANGED` for Free Play sound and Settings; Board A applies the repeat rule to forwarded requests (spec §2)                                                                                                                                                                                                                           | display                         | F3       |
| F5  | Dropped 2026-12-16: sets are managed in the editor. (Was: Sets menu on the device)                                                                                                                                                                                                                                                                                                             | display, sound engine           | F2, F3   |
| F6  | Screen mirror: `SCREEN_STATE` notices, then tiles from the flush hook, palette + RLE, rate cap                                                                                                                                                                                                                                                                                                 | display                         | F3       |
| F7  | Later: per-set sound settings, FX, pattern save/load                                                                                                                                                                                                                                                                                                                                           | all                             | F4       |

| #   | Package                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           | Folder                              | Needs         |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------- | ------------- |
| E0  | Done (#126): `sysex: true`, asked for only on Connect MIDI, never on load                                                                                                                                                                                                                                                                                                                                                                                                                         | `src/lib/midi/`                     | —             |
| E1  | Done: protocol codec: framing, 8-to-7, CRC, every command; golden vectors; hostile-input tests                                                                                                                                                                                                                                                                                                                                                                                                    | `src/lib/sysex/` (new)              | P0            |
| E2  | Done: session: request/reply with timeouts and retries, notices as events, capability gating; fake device for tests (`fake-md7.ts`)                                                                                                                                                                                                                                                                                                                                                               | `src/lib/sysex/`                    | E1            |
| E3  | **Multi-set card layout** over File System Access: pool, `SETS/`, active pointer; switch from the editor                                                                                                                                                                                                                                                                                                                                                                                          | `src/lib/sets/`, `src/lib/card/`    | — (start now) |
| E4  | Done: `DeviceCardStore` adapter passing `card-store-contract.ts`; sync to the device; progress and cancel. Tried on the unit 2026-12-15: 9-file and 2.9 MB syncs passed, unit showed "Syncing…" throughout; key on the unit cancelled mid-sync with the old manifest kept; Stop sending and unplugging mid-sync tried 2026-12-16, both keeping the old manifest                                                                                                                                   | `src/lib/card/adapters/`, hooks, UI | E2, F2, F3    |
| E5  | Done: on-device set and drift (Update set, Save as new set, Revert MD-7); card status in the set switcher; reads the card again on `CARD_CHANGED`. Tried on the unit 2026-12-16: a pad change on the MD-7 showed at once, Update set took 1–2 s and Save as new set 3–4 s (9 samples the browser already had), Revert MD-7 restored the pad. Mic takes not tried: recording one turns USB MIDI off                                                                                                | `src/lib/sets/`, hooks, UI          | E4            |
| E6  | Done: Sound and Settings read, set and follow parameter pages 0 and 1 over USB (`src/lib/params/`), gated on `HELLO`'s params bit. MIDI config and volumes stay disabled. Built against the open F4 PRs. Tried on the unit 2026-12-16: reading, the discs, patch, octave, pitch bend, LED brightness and unplugging passed; the MD-7 keeps its patch while its sound browser is open, as designed. Not tried there: USB audio from the editor, dual output, mic gain, a change during a card sync | `src/lib/params/`, hooks, UI        | E2, F4        |
| E7  | Screen mirror: object and tile decoders in `src/lib/screen/`, drawn view with a canvas fallback, screen state as live text, guide follows the device                                                                                                                                                                                                                                                                                                                                              | `src/lib/screen/`, hooks, UI        | E2, F6        |

**Critical path:** P0 → F1 (throughput) → F2 + F3 → E4 → E5. FL needs no SysEx and can start
now; it gates releasing multi-set cards. The mirror (F6, E7) branches off
after F3 and can run alongside sync. E3 and E1 can start now, since
neither needs firmware. E3 alone delivers "many sets on one card, quick switching" through a card
reader.

Each UI package follows AGENTS.md: strings through `t()`, a rendered keyboard test, an axe state,
`role="status"` for transfer progress, and an e2e journey against the fake device.

## 9. Decisions

1. ~~Enable SysEx in the editor.~~ Decided 2026-12-14: yes, asked for on Connect MIDI (#126).
2. ~~Multi-set card layout (§5).~~ Decided 2026-12-14: yes, one shared sample pool in the root and
   each set's manifest in `SETS/`. It works on today's firmware and makes switching near instant.
3. ~~Who owns firmware packages.~~ Decided 2026-12-14: we write F1–F6 as PRs, smallest first, as
   with MIDI in. The owner reviews and merges them.
4. ~~Manufacturer ID.~~ Decided 2026-12-14: stay on `7D`, the non-commercial ID, for now. If Mach
   Devices registers an ID later, only the framing bytes change (§4.1).
5. ~~Mirror on by default?~~ Decided 2026-12-14: the mirror streams only while its panel is open,
   so it never takes bandwidth from playing or syncing unseen.

## 10. Risks

- **Throughput**: measured at 120–160 KB/s (§4.4), enough. Chrome's Web MIDI may be slower than
  CoreMIDI; E1 measures it.
- **On-device file list**: until FL ships, a card with many sets hides most of its samples from
  the device's own loader. The editor should warn when the pool passes 32 WAVs.
- **SD contention**: writing while streaming samples can glitch audio; `SYNC_BEGIN` stops playback.
- **USB role**: users with USB Audio on can't sync without switching it off (a reboot). The
  editor explains this; a card reader stays a fallback.
- **Board A RAM and UART**: the tunnel adds traffic on the A↔C link; parameter dumps are paced.
- **Mirror bandwidth**: the screen stream shares the A↔C UART with keys and notes. It is capped,
  pauses during sync, and drops to screen state only if the link is busy. Playing must never lag
  because the mirror is open.
- **Released firmware**: nothing reaches users until the owner releases firmware. Every feature is
  gated on `HELLO` capabilities, and the card-folder route keeps working.
