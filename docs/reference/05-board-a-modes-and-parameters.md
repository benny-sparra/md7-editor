# 05 — Board A modes, parameters and persistence

Reference for every user-editable piece of state on Board A (`md7_display`), how it is shown, how it travels to Board B/C, and where (if anywhere) it is stored. This is the state a patch/settings editor would read or write.

Source roots. All `file:line` citations are relative to these:

- `main/…` is `md7_display/main/` (Board A firmware).
- `proto:` is `md7_protocol/include/md7_protocol.h`.

The wire format for each `CMD_*` is in `03-internal-uart-protocol.md`. This page lists only the payload that Board A actually builds (`main/comm/sound_comm.c`, `main/comm/motor_comm.c`).

> **External MIDI is output only.** (Board C → A MIDI input is in review upstream, with a proposed map for what Board A does with it: see [`../upstream/firmware-progress.md`](../upstream/firmware-progress.md).) Board A never parses incoming MIDI or SysEx. Every "editor channel" listed below is an internal UART command or an NVS/SD location. An editor needs new firmware: either a SysEx/USB-CDC handler on Board C that forwards to A, or a handler on A itself. Newer firmware does follow MIDI clock and transport (§4.7).

---

## 0. Conventions

| Term                        | Meaning                                                                                                                                                                                             |
| --------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **M0**                      | Left motor knob (Board B motor 0)                                                                                                                                                                   |
| **M1**                      | Right motor disc (Board B motor 1)                                                                                                                                                                  |
| **Keys**                    | 12 piano keys C4..B4 (MIDI 60..71) plus **C-HIGH** (MIDI 72, scanned with the keyboard). The scanner always sends velocity **100** on press and 0 on release (`main/input/piano_keyboard.c:27,86`). |
| **Fn / AUX1 / AUX2 / AUX3** | Four GPIO buttons (`main/core/synthesizer_app.c:1792-1813`), active-low                                                                                                                             |
| **notch**                   | Detent index that Board B reports in `CMD_MOTOR_STATUS` (1 byte, so at most 255 detents)                                                                                                            |
| **cd**                      | centidegrees (0..35999)                                                                                                                                                                             |
| `SET_PARAM(id,v)`           | `CMD_SET_PARAM 0x33` with payload `{param_id, value}` (`main/comm/sound_comm.c:898-902`)                                                                                                            |
| **Persist: none**           | Lives only in Board A RAM. Lost on power cycle.                                                                                                                                                     |

---

## 1. Modes and navigation

### 1.1 Mode enum (`synth_mode_t`, `main/core/synthesizer_app.h:40-50`)

| Value | Enum                      | Display name (`synthesizer_app_mode_name`, `main/core/synthesizer_app.c:2007-2019`; nav label `main/ui/ui_mode_nav.c:97-100`) | In Fn menu?                                                              | Page                |
| ----: | ------------------------- | ----------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------ | ------------------- |
|     0 | `SYNTH_MODE_FREE_PLAY`    | "Free Play"; nav "Synthesizer" since 1.0.5                                                                                    | yes (row 0)                                                              | `PAGE_MAIN`         |
|     1 | `SYNTH_MODE_CHORD`        | "Chord"                                                                                                                       | **no**: retired from the menu, code kept (`main/ui/ui_mode_nav.c:16-28`) | `PAGE_MAIN`         |
|     2 | `SYNTH_MODE_LOOPER`       | "Looper" / nav "Drum Looper"                                                                                                  | yes (row 1)                                                              | `PAGE_LOOPER`       |
|     3 | `SYNTH_MODE_BEAT_SAMPLER` | "Beat & Sampler"                                                                                                              | yes (row 2)                                                              | `PAGE_BEAT_SAMPLER` |
|     4 | `SYNTH_MODE_SEQUENCER`    | "Sequencer"                                                                                                                   | yes (row 3)                                                              | `PAGE_SEQUENCER`    |
|     5 | `SYNTH_MODE_DJ_MIXER`     | "Turntable"                                                                                                                   | yes (row 4)                                                              | `PAGE_DJ_MIXER`     |
|     6 | `SYNTH_MODE_MIDI`         | "MIDI / USB"                                                                                                                  | yes (row 5)                                                              | `PAGE_MIDI`         |
|     7 | `SYNTH_MODE_SETTINGS`     | "Settings"                                                                                                                    | yes (row 6)                                                              | `PAGE_SETTINGS`     |

**SFX browser** (`mode_sfx.c`) is an overlay (`PAGE_SFX`), not a mode. **Diagnostics** (`mode_diag.c`) is a sub-page of Settings (`PAGE_DIAGNOSE`). Neither appears in `synth_mode_t`.

`PAGE_EFFECTS` and `PAGE_MOTOR_ASSIGN` are placeholder pages that contain only a title label (`main/core/synthesizer_app.c:1247-1280`). They cannot be reached in the UI, because `ui_main_screen_create()` is never called. `ui_effects_page.c` and `ui_motor_assign_page.c` are compiled but `ui_effects_page_create()` and `ui_motor_assign_page_create()` are never called. Their sliders (Reverb/Chorus/Delay/Cutoff/Resonance, Motor 0/1 Layer, Torque Limit) are dead UI.

### 1.2 Fn mode navigation (`main/core/synthesizer_app.c:2264-2399`)

- **Fn press** opens the `PAGE_MODE_NAV` overlay:
  - M0 becomes a `MOTOR_MODE_DETENT` knob with `mode_nav_visible_count()` (= 7) detents and snaps to the current mode's row (`nav_m0_home_cd`, `:149-154`).
  - M1 becomes a 101-detent volume knob with Board B end-stops 0..35700 cd (`:300-301`, `:310-315`).
- **Turning M1 while Fn is held** edits the highlighted mode's volume for the **active output** (USB if streaming, else HP if plugged, else speaker) (`nav_m1_apply_volume`, `:317-345`). It is sent immediately as `CMD_SET_USB_VOL` / `CMD_SET_HP_VOL` / `CMD_SET_SPEAKER_VOL` and saved after 600 ms of rest (`NAV_VOL_SAVE_MS`, `:293-308`).
- **Fn release** jumps to the highlighted mode (`synthesizer_app_set_mode`) and drives M0 back to its pre-nav angle.
- 300 ms cooldown after any mode switch (`FN_COOLDOWN_MS`, `:138`).
- In Settings → Disc Notch Zero calibration, Fn confirms the calibration instead of opening nav (`:2277-2283`).
- The current mode is persisted to NVS `synth/cur_mode` (u8) on every switch (`:2253-2258`) and restored at boot. A value that is not in the nav menu (for example Chord = 1) falls back to Free Play (`:2990-3006`).

### 1.3 Per-mode output volume

`mode_has_volume()` returns true for Free Play, Chord, Looper, Beat & Sampler, Sequencer and Turntable (`main/core/synthesizer_app.c:176-184`). On mode entry the mode's three volumes are applied (`:2237-2250`).

| State             | Range   | Default | Wire                             | Persist                          |
| ----------------- | ------- | ------- | -------------------------------- | -------------------------------- |
| `mode_spk_vol[8]` | 0-100 % | 80      | `CMD_SET_SPEAKER_VOL 0x3F {pct}` | NVS `synth/mode_spk_vol` blob[8] |
| `mode_hp_vol[8]`  | 0-100 % | 60      | `CMD_SET_HP_VOL 0x40 {pct}`      | NVS `synth/mode_hp_vol` blob[8]  |
| `mode_usb_vol[8]` | 0-100 % | 100     | `CMD_SET_USB_VOL 0x54 {pct}`     | NVS `synth/mode_usb_vol` blob[8] |

The blob index is the `synth_mode_t` value, and the blob size is `SYNTH_MODE_COUNT` (8). Adding a mode changes the blob length, and the loader then resets every value to defaults (`main/state/synth_state.c:153-169`). A USB headset's inline volume keys also write `mode_usb_vol[mode]` (`synthesizer_app_set_usb_headset_volume`, `:199-216`).

### 1.4 Hardware controls by mode (summary)

| Mode           | Keys C..B                                                                             | C-HIGH                         | M0                                                                                  | M1                                                                  | AUX1                                       | AUX2                                   | AUX3                                        |
| -------------- | ------------------------------------------------------------------------------------- | ------------------------------ | ----------------------------------------------------------------------------------- | ------------------------------------------------------------------- | ------------------------------------------ | -------------------------------------- | ------------------------------------------- |
| Free Play      | play notes (`CMD_NOTE_ON/OFF`, note = key + 12·octave)                                | plays C5 + octave              | Octave, 5 detents (−2..+2); FREE disc mode also does note-tracking auto-positioning | AUX3-selected parameter (FREE), strummer (STRUM), tempo wheel (ARP) | cycle disc mode FREE PLAY → STRUM → ARP    | open/close SFX patch browser           | next M1 parameter (12 roles)                |
| Chord (hidden) | lock chord root (press only)                                                          | open/close octave-range window | Quality, 12 detents                                                                 | spring: left = arp depth, right = strum detents                     | tap: arp BPM +20; hold ≥500 ms: arp mode   | SFX browser                            | toggle auto-strum                           |
| Drum Looper    | white keys toggle voice 0-6 at current step; C#/D# = voice vol −/+4 (sound menu only) | inert                          | Bar head, 4 detents (Board B cascade)                                               | Step head, 16 detents                                               | sound menu                                 | tap: next BPM preset; hold: BPM editor | PLAY ↔ PAUSE                                |
| Beat & Sampler | play 13-key kit (`CMD_KEYPRESS_BITS`)                                                 | 13th kit key                   | Kit cursor, 13 detents                                                              | Octave, 5 detents                                                   | open FX loader / picker actions            | open assign picker / back              | picker: clear key; loader: USB mic          |
| Sequencer      | play/record/toggle selected track                                                     | 13th key                       | left 180°: track (8 det/rev, 4 used); right 180°: FX param (24 det/rev)             | track head (1 detent per step, ≤255) or popup value knob (101 det)  | tap mute · dbl FX popup · hold clear track | tap PLAY/STOP · dbl Track popup        | tap REC · dbl Master popup · hold clear all |
| Turntable      | C play/stop, C# deck stop, D/D# next/prev WAV, E pitch→0 %                            | = C                            | Pitch ±50 %, 101 detents                                                            | platter (free/velocity)                                             | next WAV                                   | WAV browser                            | platter on/off                              |
| MIDI / USB     | C/C# row ±, D/D# value −/+                                                            | inert                          | user-configured law (test target)                                                   | user-configured law                                                 | row down                                   | row up                                 | value +1                                    |
| Settings       | C# = row action alias; all keys silent                                                | Disc Notch Zero alias          | menu cursor, 5 detents                                                              | value 0-100, 101 detents                                            | act on row                                 | —                                      | —                                           |

Sources: key routing `main/core/synthesizer_app.c:1496-1675`; AUX1/AUX3 `:1826-1862`; AUX2 `:1893-1983`; AUX3 menu `:1987-1996`; motor table `main/core/motor_table.h:54-189`.

### 1.5 Motor table (`main/core/motor_table.h`)

`motor_role_t` (`:24-30`): `MOTOR_ROLE_NONE=0, MOTOR_ROLE_DETENT_SELECTOR, MOTOR_ROLE_SPRING_MOD, MOTOR_ROLE_SPLIT_FX_MOD, MOTOR_ROLE_FREE_SPIN`. `apply_motor_table()` (`main/core/synthesizer_app.c:2025-2071`) maps roles to Board B modes: DETENT_SELECTOR → `MOTOR_MODE_DETENT` + `CMD_SET_MOTOR_DETENTS`; SPRING_MOD/SPLIT_FX_MOD → `MOTOR_MODE_SPRING_RETURN`; FREE_SPIN → `MOTOR_MODE_FREE_SPIN`.

| Mode           | M0 label / role / detents / snap          | M1 label / role / detents / snap            | track_octave |
| -------------- | ----------------------------------------- | ------------------------------------------- | ------------ |
| Free Play      | Octave / DETENT / 5 / no                  | Mod / SPRING_MOD / 0 / no                   | true         |
| Chord          | Quality / DETENT / 12 / **yes**           | Play / SPRING_MOD / 0 / no                  | false        |
| Looper         | Block / DETENT / 4 / no                   | Step / DETENT / 16 / no                     | false        |
| Beat & Sampler | Key / DETENT / 13 / **yes**               | Octave / DETENT / 5 / no                    | false        |
| Sequencer      | Track/FX / DETENT / 24 (placeholder) / no | Track Head / DETENT / 60 (placeholder) / no | false        |
| Turntable      | Pitch / DETENT / 101 / no                 | Platter / FREE_SPIN / 0 / no                | false        |
| MIDI / USB     | M0 knob / FREE_SPIN (then the saved law)  | M1 knob / FREE_SPIN (then the saved law)    | false        |
| Settings       | Menu / DETENT / 5 / **yes**               | Value / DETENT / 101 / **yes**              | false        |

`motor_mode_t` (`proto:258-270`): `MOTOR_MODE_DETENT=0, MOTOR_MODE_FREE_SPIN=1, MOTOR_MODE_SPRING_RETURN=2, MOTOR_MODE_END_STOP=3, MOTOR_MODE_HAPTIC_CLICKS=4, MOTOR_MODE_FINE_DETENT=5`.

**`motor_assign_t` is not used by Board A.** The enum `ASSIGN_FILTER_CUTOFF=0, ASSIGN_FILTER_RES, ASSIGN_FX_MIX, ASSIGN_FX_TIME, ASSIGN_VOLUME, ASSIGN_BPM, ASSIGN_ARP_RATE, ASSIGN_NONE` (`proto:324-333`) is defined but never referenced, and `PARAM_MOTOR0_ASSIGN` / `PARAM_MOTOR1_ASSIGN` (0x08/0x09) are never sent. Motor behaviour is fixed per mode by `s_motor_table`. The only user-assignable knob behaviour is on the MIDI page (§9).

---

## 2. Free Play

Files: `main/modes/mode_freeplay.c`, `main/modes/mode_sfx.c`, `main/core/synthesizer_app.c`.

### 2.1 Patch / sound selection

| Item            | Detail                                                                                                                                                                                                                                                                                                                   |
| --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Variable        | `s_current_patch` (u16, `mode_freeplay.c:46`). The SFX browser keeps its own `s_fx_id` (`mode_sfx.c:30`) and hands it to `freeplay_set_patch()`                                                                                                                                                                          |
| Slot space      | 0..359 (`SFX_NUM_SLOTS 360`, `main/modes/mode_sfx.h:11-12`)                                                                                                                                                                                                                                                              |
| 0..127          | Juno-106 (AMY) factory patches                                                                                                                                                                                                                                                                                           |
| 128..255        | DX7 factory patches                                                                                                                                                                                                                                                                                                      |
| 256             | "dpwe piano"                                                                                                                                                                                                                                                                                                             |
| 257             | "amyboard default"                                                                                                                                                                                                                                                                                                       |
| 258..359        | **User WAV slots** (102). Each is a file record in Board C's SD `load_info.json`. Names are synced through `CMD_SLOT_LIST_REQ/RESP`. An empty slot shows "- reserved -" (`mode_sfx.c:108-115`)                                                                                                                           |
| `NUM_PATCHES`   | 258 (`proto:218`)                                                                                                                                                                                                                                                                                                        |
| Wire: factory   | `CMD_SET_SOUND_FX 0x3C {id_lo, id_hi}` (`sound_comm.c:914-919`). It is also sent on Free Play entry and whenever the value changes (`mode_freeplay.c:1899-1915`)                                                                                                                                                         |
| Wire: user slot | `CMD_SLOT_PATCH_ARM 0x79 {slot_lo, slot_hi}`, acknowledged by `CMD_SLOT_PATCH_ARM_RESP {slot, ok}`. Board C decodes the WAV into a RAM PCM preset (user patch 1024, 8 voices) with trim and base tune baked in (`mode_freeplay.c:35-41,1740-1810`). Choosing a factory patch afterwards sends `CMD_SAMPLER_MODE {0,0,0}` |
| UI              | Top chip: "#&lt;n&gt;" plus patch name (font shrinks above 26/29 chars, `mode_freeplay.c:193-203`)                                                                                                                                                                                                                       |
| Browser         | AUX2 opens it. M0 becomes `MOTOR_MODE_FINE_DETENT`, 36 detents per revolution, **1 click = 1 slot**, clamped (no wrap) to 0..359 (`mode_sfx.c:117-138,384-418`). Factory patches apply immediately while scrolling. A user slot arms after the disc rests for 300 ms (`SFX_PREVIEW_SETTLE_US`, `:197`). AUX2 closes it   |
| Persist         | NVS `synth/sound_fx` **u16** (0..359), written when the browser closes (`mode_sfx.c:25-26,329-346,469-478`) and restored at boot (`main/core/synthesizer_app.c:3009-3013`). Chord mode uses the same patch                                                                                                               |
| Unused API      | `freeplay_patch_next/prev` (`mode_freeplay.c:1158-1168`, they wrap) have no callers                                                                                                                                                                                                                                      |

#### 2.1.1 User-slot pitch tune (SFX browser, user slot highlighted)

Opened with AUX3 while a slot from 258..359 is browsed (`mode_sfx.c:176-327`). M1 becomes a 101-detent absolute knob. AUX3 toggles SEMI/FINE, AUX1 saves, AUX2 goes back.

| Param          | UI     | Range        | Step / mapping                                            | Default                                   | Wire                                                              | Persist                                |
| -------------- | ------ | ------------ | --------------------------------------------------------- | ----------------------------------------- | ----------------------------------------------------------------- | -------------------------------------- |
| `s_tune_semi`  | "SEMI" | −24..+24 st  | `semi = (notch*48+50)/100 − 24` (≈2 detents per semitone) | value read from Board C (`CMD_SLOT_INFO`) | `CMD_SLOT_PITCH_SET 0x77 {slot_lo, slot_hi, semi(i8), cents(i8)}` | Board C SD `load_info.json` (per slot) |
| `s_tune_cents` | "FINE" | −100..+100 c | `cents = notch*2 − 100` (2 c per detent)                  | value read from Board C                   | same frame                                                        | same                                   |

The tune is per slot. Beat & Sampler kit keys and the sequencer WAV keys play the same tune.

### 2.2 Disc modes (AUX1) — `fp_disc_mode_t` (`mode_freeplay.c:116-126`)

|             Value | Name shown  | Colour   | M0                                                                                                       | M1                                                                                                                                                                                                       |
| ----------------: | ----------- | -------- | -------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
|  0 `FP_DISC_FREE` | "FREE PLAY" | 0x55CCFF | octave detent knob + note-tracking auto-position (`CMD_SET_MOTOR_ANGLE`, cycles held notes every 300 ms) | current AUX3 parameter                                                                                                                                                                                   |
| 1 `FP_DISC_STRUM` | "STRUM"     | 0xFF8844 | octave                                                                                                   | 20-detent strummer: each detent crossed rolls the held notes (max 6, 15 ms apart). Velocity 40..120 follows drag speed (full at 500°/s). Minimum gap 60 ms. Forward = down-stroke (`:128-135,1621-1651`) |
|   2 `FP_DISC_ARP` | "ARP"       | 0xAA66FF | octave                                                                                                   | free-spin tempo wheel                                                                                                                                                                                    |

The disc mode is RAM only and starts at FREE PLAY on every boot. In STRUM and ARP the keys still sound. The right-hand chip shows "n HELD" or "BPM nnn".

**Free Play arpeggiator.** The arp runs entirely on Board A and Board C sees only `CMD_NOTE_ON/OFF` (`mode_freeplay.c:137-144,1454-1540`):

| Param               | Range                                                | Step                        | Default | Notes                                                                                                                |
| ------------------- | ---------------------------------------------------- | --------------------------- | ------- | -------------------------------------------------------------------------------------------------------------------- |
| `s_arp_bpm` (float) | 40..240 BPM                                          | 1 BPM per 6° of M1 rotation | 120     | displayed as "BPM %d". RAM only                                                                                      |
| Rate                | 8th notes (`FP_ARP_STEPS_PER_BEAT 2`)                | fixed                       | —       | gate = 80 % of interval, at least 40 ms                                                                              |
| Order               | held-note order, cycles up                           | fixed                       | —       | **No arp mode/octave selection in Free Play.** `PARAM_ARP_MODE` (0x0A) and `PARAM_ARP_OCTAVES` (0x0B) are never sent |
| Velocity            | 95 (`FP_ARP_VEL`)                                    | fixed                       | —       |                                                                                                                      |
| Start delay         | 150 ms after the last press (`FP_ARP_PRESS_MUTE_US`) | fixed                       | —       |                                                                                                                      |

### 2.3 Octave shift

| Item     | Detail                                                                                                                                                                                                                             |
| -------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Variable | `s_synth_state.current_octave` (i8)                                                                                                                                                                                                |
| Range    | −2..+2 (M0 has 5 detents. Board B computes the octave and reports it in `CMD_MOTOR_STATUS` / `CMD_OCTAVE_SHIFT`, `main/comm/motor_comm.c:238-241`)                                                                                 |
| Effect   | Free Play sends absolute MIDI notes `60+key+12·oct`, clamped 0..127 (`main/core/synthesizer_app.c:1629-1667`). The octave is **not** forwarded as `CMD_SET_OCTAVE` in Free Play (`:2484-2487`, `main/state/synth_state.c:388-410`) |
| UI       | 5-segment octave meter, colours −2 purple, −1 blue, 0 white, +1 yellow, +2 orange (`mode_freeplay.c:221-225`); +1 shows green on the unit                                                                                          |
| Persist  | NVS `synth/octave` (i8) is written by `synth_state_save_presets` but **forced to 0 at boot** (`main/state/synth_state.c:93-95`). Effectively not persisted                                                                         |

### 2.4 AUX3 parameter menu (M1 roles) — `m1_role_t` (`mode_freeplay.c:62-91`)

AUX3 advances `s_m1_role` (wraps after REL). The selected control is highlighted on the panel for 8 s (`FP_MENU_HOLD_US`). A newly selected role ignores M1 until the disc actually moves (`s_m1_just_selected`, `:1981-1998`). Sends are rate-limited to 50 Hz (`:2007-2011`). In STRUM and ARP the menu takes M1 only while the 8 s window is open.

| Idx | Enum        | UI name (chip / short) | M1 motor mode | Angle → value                                                                       | Range / display                                                                    | Default (`s_pval`, `:82-83`) | Wire                                                                                                                                                                                        |
| --: | ----------- | ---------------------- | ------------- | ----------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------- | ---------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
|   0 | `M1_BEND`   | "BEND" / "BND"         | SPRING_RETURN | ±90° travel, 1.5° centre deadband → −127..+127                                      | "%+d"                                                                              | 0                            | `CMD_PITCH_BEND 0x4D {lo7, hi7}`, 14-bit, 8192 = centre. `raw = 8192 + v·8191/127` (v ≥ 0) or `8192 + v·8192/127` (`:2017-2026`, `sound_comm.c:1289-1293`). Reset to 8192 when leaving BEND |
|   1 | `M1_MOD`    | "MOD"                  | SPRING_RETURN | 0..180° → 0..127                                                                    | "%d"                                                                               | 0                            | `SET_PARAM(PARAM_FILTER_MOD 0x16, v)` (LFO → cutoff depth)                                                                                                                                  |
|   2 | `M1_FILTER` | "FILT"                 | FREE_SPIN     | 0..360° → 0..127                                                                    | "%d"                                                                               | 127                          | `SET_PARAM(PARAM_FILTER_CUTOFF 0x06, v)`                                                                                                                                                    |
|   3 | `M1_RES`    | "RES"                  | FREE_SPIN     | 0..360° → 0..127                                                                    | "%d"                                                                               | 64                           | `SET_PARAM(PARAM_FILTER_RES 0x07, v)`                                                                                                                                                       |
|   4 | `M1_FENV`   | "ENV"                  | FREE_SPIN     | 0..360° → 0..127                                                                    | "%d"                                                                               | 64                           | `SET_PARAM(PARAM_FILTER_ENV 0x14, v)` (EG → cutoff depth)                                                                                                                                   |
|   5 | `M1_KBD`    | "KBD"                  | FREE_SPIN     | 0..360° → 0..127                                                                    | "%d"                                                                               | 64                           | `SET_PARAM(PARAM_FILTER_KBD 0x15, v)` (key tracking)                                                                                                                                        |
|   6 | `M1_FTYPE`  | "TYPE"                 | FREE_SPIN     | **stepped**: every 40° of rotation moves one zone, wrapping. Stored as `zone·32+16` | `{ "LP12", "LP24", "BP", "HP" }` (`:229`); zone = v ≥ 96→3, ≥ 64→2, ≥ 32→1, else 0 | 48 (LP24)                    | `SET_PARAM(PARAM_FILTER_TYPE 0x13, zone 0..3)`, sent only when the zone changes                                                                                                             |
|   7 | `M1_VIB`    | "VIB"                  | FREE_SPIN     | 0..360° → 0..127                                                                    | "%d"                                                                               | 0                            | `SET_PARAM(PARAM_VIBRATO 0x0E, v)` (0 = off)                                                                                                                                                |
|   8 | `M1_ATK`    | "ATK"                  | FREE_SPIN     | 0..360° → 0..127                                                                    | fader + curve                                                                      | 0                            | `SET_PARAM(PARAM_ADSR_ATTACK 0x0F, v)`                                                                                                                                                      |
|   9 | `M1_DEC`    | "DEC"                  | FREE_SPIN     | 0..360° → 0..127                                                                    | fader                                                                              | 0                            | `SET_PARAM(PARAM_ADSR_DECAY 0x10, v)`                                                                                                                                                       |
|  10 | `M1_SUS`    | "SUS"                  | FREE_SPIN     | 0..360° → 0..127                                                                    | fader                                                                              | 127                          | `SET_PARAM(PARAM_ADSR_SUSTAIN 0x11, v)`                                                                                                                                                     |
|  11 | `M1_REL`    | "REL"                  | FREE_SPIN     | 0..360° → 0..127                                                                    | fader                                                                              | 0                            | `SET_PARAM(PARAM_ADSR_RELEASE 0x12, v)`                                                                                                                                                     |

Units: all values are raw 0..127 (BEND is ±127). Board A does not convert them to Hz or ms. **Persist: none.** These are RAM statics, not reset by patch changes, not re-sent after a patch change or a Board C reboot, and not stored per patch. The defaults are display values only. Board A never reads the patch's real values back from Board C.

The panel VOL knob mirrors the nav-menu volume of the active output (§1.3) and is display only.

### 2.5 Effects page / legacy presets (not reachable)

`synth_state_t.presets[8]` (`main/state/synth_state.h:20-38`, defaults `main/state/synth_state.c:39-64`) holds 8 presets ("Smooth Pad", "Lead Synth", "Bass Drop", "Arp Seq", "Organ", "Brass", "Strings", "FX Special"). Each preset stores reverb, chorus, delay, filter_cutoff and filter_resonance (0..127). There is no UI to edit or select them. `synth_state_load_presets` recalls `cur_preset` once at boot, which sends 5 `SET_PARAM`s (`:195,348-357`):

| Field            | Param sent                 | Alias (`proto:317-322`) |
| ---------------- | -------------------------- | ----------------------- |
| reverb           | `PARAM_FX_MIX 0x02`        | `I2C_PARAM_REVERB`      |
| chorus           | `PARAM_FX_RATE 0x05`       | `I2C_PARAM_CHORUS`      |
| delay            | `PARAM_FX_TIME 0x03`       | `I2C_PARAM_DELAY`       |
| filter_cutoff    | `PARAM_FILTER_CUTOFF 0x06` |                         |
| filter_resonance | `PARAM_FILTER_RES 0x07`    |                         |

These are stored in NVS `synth/p{0..7}_{rev,cho,dly,cut,res}` (u8). The boot recall runs inside `synth_state_init()` **before** the wait loop for Board C (`main/core/synthesizer_app.c:2977-2978` vs `:3015+`), so the frames are usually lost.

### 2.6 Free Play UART summary

`CMD_NOTE_ON/OFF` (key presses, strum, arp) · `CMD_SET_SOUND_FX` · `CMD_SLOT_PATCH_ARM` · `CMD_SAMPLER_MODE` · `CMD_PITCH_BEND` · `CMD_SET_PARAM` (0x06, 0x07, 0x0E-0x16) · `CMD_VU_STREAM` / `CMD_WAVE_STREAM` on page show/hide (`mode_freeplay.c:1114-1139`) · Board B `CMD_SET_MOTOR_MODE/DETENTS/ANGLE`.

---

## 3. Chord mode (code present, not reachable from the Fn menu)

File: `main/modes/mode_chord.c`. It is reachable only if `synth/cur_mode` = 1, and at boot that falls back to Free Play (§1.2). All state is RAM only and **reset on every entry** (`chord_mode_enter`, `:916-960`).

| Param       | Variable                                | Range / values                                                                                                                                                                                                                                                                              | Step               | Default         | Control                          | Wire                             |
| ----------- | --------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------ | --------------- | -------------------------------- | -------------------------------- |
| Root        | `s_root`                                | 0..11, `{"C","C#","D","D#","E","F","F#","G","G#","A","A#","B"}` (`:104-106`)                                                                                                                                                                                                                | key press          | 0 (C), unlocked | keys C..B (press locks the root) | `CMD_NOTE_ON/OFF` per chord tone |
| Quality     | `s_type` (`ch_type_t`, `:87-90`)        | `CH_MAJOR=0, CH_MINOR, CH_DIM, CH_AUG, CH_DOM7, CH_MIN7, CH_MAJ7, CH_M7B5, CH_DIM7, CH_SUS4, CH_POWER, CH_ADD9`. Names `"MAJOR","MINOR","DIM","AUG","7TH","MIN7","MAJ7","M7B5","DIM7","SUS4","POWER","ADD9"`. Suffixes `"","m","dim","aug","7","m7","maj7","m7b5","dim7","sus4","5","add9"` | M0 detent          | MAJOR           | M0 (12 detents)                  | —                                |
| Intervals   | `chord_build_intervals` (`:222-240`)    | MAJ 0,4,7 · MIN 0,3,7 · DIM 0,3,6 · AUG 0,4,8 · 7 0,4,7,10 · m7 0,3,7,10 · maj7 0,4,7,11 · m7b5 0,3,6,10 · dim7 0,3,6,9 · sus4 0,5,7 · 5 0,7,12 · add9 0,4,7,14                                                                                                                             |                    |                 |                                  |                                  |
| Low octave  | `s_low_oct`                             | 2..6                                                                                                                                                                                                                                                                                        | 1                  | 4               | C-HIGH window, M0 (5 det)        |                                  |
| High octave | `s_high_oct`                            | 2..6                                                                                                                                                                                                                                                                                        | 1                  | 5               | C-HIGH window, M1 (5 det)        |                                  |
| Velocity    | `s_velocity`                            | fixed                                                                                                                                                                                                                                                                                       | —                  | 100             | —                                |                                  |
| Arp BPM     | `s_arp_bpm`                             | 60..240, wraps to 60                                                                                                                                                                                                                                                                        | +20 per AUX1 tap   | 120             | AUX1 short                       | — (8th notes, `:753`)            |
| Arp mode    | `s_arp_mode` (`arp_mode_t`, `:101-102`) | `ARP_UP=0, ARP_DOWN, ARP_UPDOWN, ARP_RANDOM`, shown `"UP","DOWN","UP-DN","RND"`                                                                                                                                                                                                             | AUX1 hold ≥ 500 ms | UP              |                                  |                                  |
| Arp depth   | `s_arp_depth`                           | 0..1 (M1 left, 14° deadband, full at 150°)                                                                                                                                                                                                                                                  | continuous         | 0               | M1                               |                                  |
| Auto-strum  | `s_auto_on`                             | bool                                                                                                                                                                                                                                                                                        | AUX3               | off             |                                  | 450 ms per step                  |
| Hit length  | `CH_HIT_MS`                             | 700 ms                                                                                                                                                                                                                                                                                      | const              |                 |                                  |                                  |

The patch is the shared Free Play/SFX patch, sent with `CMD_SET_SOUND_FX` (`:813-818`). `CMD_PLAY_CHORD 0x35` and the `chord_quality_t` enum (`proto:335-340`: `CHORD_MAJOR=0, CHORD_MINOR, CHORD_DIM, CHORD_AUG`) are **not used**. Chords are expanded into individual notes on Board A.

---

## 4. Sequencer (4-track)

Files: `main/modes/mode_sequencer.[ch]`, `main/ui/ui_sequencer_mode.c`.

> Sections 4 and 5 describe display `39b57053` (protocol `114a790` for `proto:` lines). The rest of this page still describes display `a58eecc`, unless it says otherwise.

### 4.1 Data model (`main/modes/mode_sequencer.c:61-109`, `mode_sequencer.h:38-42`)

```c
#define SEQ_TRACKS 4   SEQ_KEYS 13   SEQ_FX_COUNT 6   SEQ_BARS_MAX 99   SEQ_TS_COUNT 18
#define SEQ_STEPS_PER_BAR_MAX 24  SEQ_STEPS_MAX 2376 (99×24)
#define SEQ_EVTS_PER_STEP 13 (=SEQ_KEYS)   SEQ_TICKS_PER_QUARTER 48 (PPQ)   SEQ_TICKS_PER_STEP 12

typedef struct __attribute__((packed)) {      // 6 bytes
    uint8_t  key;   // 0..12 (C4..B4, C-HIGH); 0xFF = free slot
    uint8_t  tick;  // press offset inside the step, PPQ-48 ticks
    uint16_t dur;   // held length in ticks
    uint8_t  vel;   // captured velocity (keys always send 100)
    uint8_t  flags; // bit0 = quantized capture
} seq_evt_t;

typedef struct { uint8_t kind; uint16_t val; uint8_t bank; } seq_kit_t;
  // kind: SEQ_KIT_NONE=0 / SEQ_KIT_WAV=1 (val=slot 258..359) / SEQ_KIT_DRUM=2 (val=GM note)

typedef struct {
    uint8_t type;            // SEQ_TRACK_NOTES=0 / SEQ_TRACK_SAMPLER=1
    uint8_t bars;            // 1..99
    int8_t  octave;          // NOTES: -2..+2
    uint16_t patch;          // NOTES: 0..257
    uint8_t fx[6];           // ATK,LPF,HPF,PITCH,REL,PAN
    bool    fx_touched[6];
    uint8_t volume;          // 0..127
    bool    muted;
    seq_kit_t kit[13];
    volatile uint16_t head;  // runtime
    seq_evt_t *ev;           // steps × 13 slots (PSRAM)
} seq_track_t;
```

- **Step** = a 16th note, 12 ticks (one beat of the time signature before display `a05e1a3c`). A bar is `numerator × 16 / denominator` steps, so 4/4 is 16 and 6/4 is 24 (`:262-272`). Loop length = `bars` × that, capped at 2376 (`track_loop`, `:280-286`).
- **Storage**: `2376 × 13 × 6 B ≈ 185 KB` per track in PSRAM (`storage_alloc`, `:2159-2196`). If allocation fails, the fallback is 128 steps per track in internal RAM.
- **Persist:** patterns, track settings, BPM and time signature are saved to Board A NVS (§4.6). Nothing goes to the SD card.

### 4.2 Track parameters (Track popup, AUX2 double-tap; `popup_adjust`, `:972-1091`)

The popup has 5 items for NOTES tracks (TYPE · LOOP BARS · PATCH · OCTAVE · VOLUME) and 4 for SAMPLER tracks (TYPE · LOOP BARS · KEYS · VOLUME) (`:925-935`). M0 selects an item and M1 (101-detent value knob) adjusts it.

| UI row         | Field    | Range                                                                            | Step                       | Default (`defaults_init`, `:1829-1853`) | Display                              | Wire to Board C                                                                                                                                                                                      |
| -------------- | -------- | -------------------------------------------------------------------------------- | -------------------------- | --------------------------------------- | ------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| TYPE           | `type`   | NOTES / SAMPLER                                                                  | M1 direction (+ = SAMPLER) | NOTES                                   | "NOTES"/"SAMPLER"                    | `CMD_SEQ_TRK_SETUP 0x80 {track, type, patch_lo, patch_hi}` (debounced)                                                                                                                               |
| LOOP BARS      | `bars`   | 1..99                                                                            | ±1                         | 1                                       | "%u"                                 | none (Board A clock)                                                                                                                                                                                 |
| PATCH (NOTES)  | `patch`  | 0..257, wraps                                                                    | ±1                         | 0                                       | "#%03u &lt;name&gt;"                 | `CMD_SEQ_TRK_SETUP`                                                                                                                                                                                  |
| OCTAVE (NOTES) | `octave` | −2..+2                                                                           | ±1                         | 0                                       | "%+d"                                | none (Board A transposes note numbers)                                                                                                                                                               |
| VOLUME         | `volume` | 0..127                                                                           | ±2 per detent              | 127                                     | "%u"                                 | `CMD_SEQ_TRK_PARAM 0x83 {track, SEQ_TRK_PARAM_VOL=6, muted?0:vol}`                                                                                                                                   |
| KEYS (SAMPLER) | `kit[k]` | sound index 0..114: 0 = NONE, 1..12 = drums, 13..114 = WAV slots 258..359, wraps | ±1                         | all NONE                                | "C4: DRUM 35 KICK" / "C4: #270 name" | `CMD_SEQ_TRK_KIT 0x81 {track, 13×{kind, val_lo, val_hi, bank}}`. A WAV key with no loaded bank is sent as NONE (`:429-442`). Banks are loaded with `CMD_SLOT_BANK_LOAD` from pool 2..14 (`:215-225`) |
| (mute)         | `muted`  | bool                                                                             | AUX1 tap                   | false                                   | grid                                 | sent as VOL = 0                                                                                                                                                                                      |

Sequencer drum list (`:602-608`): `KICK 35, SNARE 38, CHH 42, OHH 46, HITOM 48, LOTOM 45, CLAP 39, CRASH 49, RIDE 51, COWBELL 56, CONGA 62, CABASA 69`.

Event note mapping (`event_midi`, `:304-314`): SAMPLER `60+key`. NOTES `60 + key + 12·octave + pitch_semi`, clamped 0..127. Played with `CMD_SEQ_TRK_NOTE 0x82 {track, on, note, vel}`.

### 4.3 Track FX (FX popup, AUX1 double-tap; or M0 right half)

`SEQ_FX_*` indexes equal `seq_trk_param_t` (`proto:517-524`). FX are sent only after they have been touched (`fx_touched`, `:444-451`, set at `:988`).

| UI    | Index / param           | Range                  | Step                | Default | Display            | Wire                                                                        |
| ----- | ----------------------- | ---------------------- | ------------------- | ------- | ------------------ | --------------------------------------------------------------------------- |
| ATK   | 0 `SEQ_TRK_PARAM_ATK`   | 0..127                 | ±1                  | 0       | "%u"               | `CMD_SEQ_TRK_PARAM {t,0,v}`                                                 |
| LPF   | 1 `SEQ_TRK_PARAM_LPF`   | 0..127                 | ±1                  | 127     | "%u"               | `{t,1,v}`                                                                   |
| HPF   | 2 `SEQ_TRK_PARAM_HPF`   | 0..127                 | ±1                  | 0       | "%u"               | `{t,2,v}`                                                                   |
| PITCH | 3 `SEQ_TRK_PARAM_PITCH` | stored 40..88 (64 = 0) | ±1 (2 units = 1 st) | 64      | "%+d ST", −12..+12 | **not sent**. Board A transposes NOTES tracks (`fx_pitch_semi`, `:295-302`) |
| REL   | 4 `SEQ_TRK_PARAM_REL`   | 0..127                 | ±1                  | 0       | "%u"               | `{t,4,v}`                                                                   |
| PAN   | 5 `SEQ_TRK_PARAM_PAN`   | 0..127, 64 = centre    | ±1                  | 64      | "%u"               | `{t,5,v}`                                                                   |

`send_track_fx` sends ATK/LPF/HPF/REL/PAN for both track types (`:444-451`). PITCH applies to NOTES tracks only.

### 4.4 Master parameters (Master popup, AUX3 double-tap; `:1058-1082`)

| UI row       | Var           | Range                                                            | Step         | Default   | Wire                                                                  |
| ------------ | ------------- | ---------------------------------------------------------------- | ------------ | --------- | --------------------------------------------------------------------- |
| "BPM 50-180" | `s_bpm`       | 50..180                                                          | ±1           | 120       | `CMD_SET_BPM 0x34`, payload **`{lo, hi}`** (`sound_comm.c:2123-2127`) |
| "TIME SIG"   | `s_ts_idx`    | 18 entries `{1/2,2/2,3/2,1/4..6/4,1/8..9/8}` (`:103-109`), wraps | ±1           | 6 (4/4)   | none (Board A)                                                        |
| "SAMPLING"   | `s_free_mode` | "QUANTIZED" / "FREE PLAY"                                        | M1 direction | QUANTIZED | none                                                                  |

Clock: Board C runs at `CMD_SET_PATTERN_LEN {16, 12}` (16th-note pulses) and returns `CMD_BEAT_PULSE`. Board A fires one step per pulse (`:1646-1679`).

**A time signature change does not move or rescale events** (`:1066-1077`). They stay at their absolute step number, so their bar and beat positions change, and only the four heads are wrapped into the new loop length. Events past the new end of a loop stay in RAM and come back if the loop is made longer, but they are not saved (§4.6). Shortening LOOP BARS behaves the same way.

### 4.5 Transport / editing

- AUX2 tap toggles PLAY/STOP. AUX3 tap toggles REC, which arms and then starts on the first key press. AUX1 hold clears the selected track. AUX3 hold clears all tracks (`:1746-1821`). Double-tap window 300 ms, hold 600 ms (`:239-240`).
- In STOP, a key toggles an event at the cursor step (`tick = 0`, `dur = ticks_per_step`, `flags = 1`, `:1115-1160`). REC captures the press offset and length (FREE) or snaps them to the grid (QNT).
- Mode exit sends `CMD_SEQ_TRK_SETUP {t, SEQ_TRACK_OFF=0xFF, 0, 0}` for every track, plus run off and drums off, then saves if anything changed (`:2347-2363`).
- AUX2 is play/stop here, so the SFX browser cannot open. The sequencer branch in the AUX2-exit handler (`main/core/synthesizer_app.c:2218-2240`) is dead code.
- `CMD_SEQ_NOTE 0x7B` and `CMD_SET_DRUM_PATTERN 0x39` wrappers exist (`sound_comm.c:2149-2165`) but have no callers.

### 4.6 Persistence (`mode_sequencer.c:1855-2157`)

One blob, NVS `synth/seq1`, format version 2 (`:1864-1866`). A version 1 blob, whose steps were beats, is moved onto the 16th-note grid when it loads (`:2032-2037,2087-2116`). It is separate from `load_info.json`, and no UART or SysEx command reads or writes it.

| Part                    | Fields, in order (16-bit values little-endian)                                                                                                                 |
| ----------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Header (6 B)            | version u8 · selected track u8 · BPM u16 · time signature index u8 · sampling mode u8 (1 = free)                                                               |
| Each track, 0..3 (68 B) | type u8 · bars u8 · octave i8 · patch u16 · volume u8 · muted u8 · 6 × FX u8 · 13 × {kit kind u8, value u16, bank u8} · steps saved u16 · truncated u8         |
| Each saved step         | event count u8, then that many × {key u8, tick u8, duration u16, velocity u8, flags u8}. Only steps inside the track's current loop are written (`:1978-1998`) |

- **Budget and truncation.** The blob is at most 10240 B (`SEQ_NVS_MAX`, `:1867`). Tracks are written in order, and a track stops at the first step that doesn't fit (`:1986`). The flag stays set for the tracks after it, and whatever of their settings doesn't fit is silently dropped. On load the missing bytes read as zero (`:1883-1887`), so the first cut-off track can come back with zeros such as volume 0, and any track after it keeps its defaults. The log reports truncation (`:2014-2017,2119-2122`), but nothing on screen does.
- **NVS space.** The partition is 24 KB (`md7_display/partitions.csv`) and also holds every other key. By our estimate a rewrite of a blob near 10 KB may not fit. Not tested; a failed write is only logged, and the state is not retried until it changes again (`:2009-2017`).
- **When it saves.** A hash of the state is taken every 250 ms (`:1902-1934,2145-2152`). The blob is written once the hash has been still for 1.5 s (`:2154-2155`), and on leaving the mode if a change is pending (`:2361`). This runs only while the Sequencer is the current mode (`synthesizer_app.c:3044`).
- **When it restores.** Once per power-up, on the first entry to the Sequencer (`:2287-2294`), which is at boot if it was the last mode. Only format versions 1 and 2 are read; any other is ignored (`:2032-2036`). BPM, time signature, selected track, bars, octave, volume, patch and event keys are range-checked (`:2044-2112`); FX values and kit values are not.
- **Not saved:** transport state, heads, popups, `fx_touched`.
- **Kit kinds and FX after a restart:** see §13.4, items 10 and 15.
- A restored WAV key carries its old bank number until the slot's bank is loaded again, because the banks are cleared before the blob is read (`:2284-2291`).

### 4.7 MIDI clock and transport

The setting is Settings → **MIDI Clock** (Settings → Developer → MIDI Clock since 1.0.5, §10): Internal (default), Send or External (`main/modes/mode_settings.c:31-34,242-245`). Board A stores it in NVS `md7midi/clk` and sends it to Board C as `CMD_MIDI_CLOCK_MODE 0xA0` when it changes or Board C restarts (`main/modes/midi_clock.c:53-69,96-106`). Board C runs the clock itself; the bytes on the wire are in [10](10-midi-implementation.md).

- **External.** Start, Continue and Stop from a host act on the page being shown, Sequencer or Drum Looper (`midi_clock.c:116-132`). On the Sequencer, Start plays from step 1, also when already playing. Continue, when stopped, plays on from the heads' positions; as Stop rewinds them, the first step heard is step 2 unless the dial has moved since. All three are ignored while the Fn menu is open (`mode_sequencer.c:1306-1325`).
- **Tempo shown.** While a clock is locked or lost, the screen shows the followed tempo (`mode_sequencer.c:2493`). The stored BPM is unchanged, and sub-step offsets and note lengths are still timed from it (`:274-278`).
- **Send.** Starting PLAY or REC sends `CMD_MIDI_TRANSPORT 0xA1` with the step alignment, so Start goes out on the first step (`:1276-1281`). Stopping or leaving the mode sends Stop (`:1258,2349`).

---

## 5. Drum Looper

File: `main/modes/mode_drum_looper.[ch]`. 16 steps × 7 voices. 1 step = a 16th note, so the pattern is one 4/4 bar (`CMD_SET_PATTERN_LEN {16, 12}`, `:522-525`). Describes display `39b57053` (see the note in §4).

### 5.1 Pattern

| Item          | Detail                                                                                                                   |
| ------------- | ------------------------------------------------------------------------------------------------------------------------ |
| Storage       | `uint8_t s_pattern[16]`, bit v = voice v on (`:124`)                                                                     |
| Default       | Only when no valid saved state exists (`:482-492`): kick steps 0,4,8,12 · snare 4,12 · CHH every even step               |
| Edit          | white keys C D E F G A B (60,62,64,65,67,69,71) = voices 0..6 toggle at the current step (`:735-756,809-819`)            |
| Step velocity | voice 0-1: 100, voices 2-3: 70, voices 4-6: 85, then × `vol/127` (`:253-258,722-726`)                                    |
| Mode          | `looper_mode_t`: `LOOPER_MODE_EDIT=0, LOOPER_MODE_PLAY=1, LOOPER_MODE_PAUSE=2`. Starts in PAUSE. AUX3 toggles PLAY/PAUSE |
| Persist       | NVS `synth/loop1` (§5.4). It survives mode changes and reboots                                                           |

### 5.2 Voices / sound menu (AUX1)

Voice bank (`:32-51`, 21 entries; the "12 built-in drums" in `mode_drum_looper.h:24` is stale):

| Idx | Name    | GM note |     | Idx | Name    | GM note |
| --: | ------- | ------: | --- | --: | ------- | ------: |
|   0 | Kick    |      35 |     |  11 | SideStk |      37 |
|   1 | Snare   |      38 |     |  12 | ElecSnr |      40 |
|   2 | CHH     |      42 |     |  13 | HiFloor |      43 |
|   3 | OHH     |      46 |     |  14 | PedalHH |      44 |
|   4 | HiTom   |      48 |     |  15 | LoMidTm |      47 |
|   5 | LoTom   |      45 |     |  16 | Chinese |      52 |
|   6 | Clap    |      39 |     |  17 | RideBl  |      53 |
|   7 | Crash   |      49 |     |  18 | HiAgogo |      67 |
|   8 | Ride    |      51 |     |  19 | LoAgogo |      68 |
|   9 | Cowbell |      56 |     |  20 | Maracas |      70 |
|  10 | Cabasa  |      69 |     |     |         |         |

| Per-voice param | Var                          | Range                                        | Step                                                                    | Default          | UI                                | Wire                                                                                                                                           | Persist                                 |
| --------------- | ---------------------------- | -------------------------------------------- | ----------------------------------------------------------------------- | ---------------- | --------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------- |
| Source          | `s_src[v]` {kind, val, bank} | DRUM (bank index 0..20) or WAV slot 258..359 | M0 in the sound menu (list = 21 drums + 102 slots); Fn+key cycles drums | voice v = bank v | "D&lt;n&gt;" / slot number + name | DRUM: `CMD_LOOPER_VOICE_NOTE 0x87 {voice, note, vel}`. WAV: `CMD_SEQ_TRK_KIT` on track 3 (`LOOPER_TRK`) + `CMD_SEQ_TRK_NOTE {3, 1, 60+v, vel}` | NVS `synth/loop1`, with the gap in §5.4 |
| Volume          | `s_vol[v]`                   | 0..127                                       | ±4 (C#/D# in the menu)                                                  | 100              | "VOL %u"                          | velocity scaling only                                                                                                                          | `loop1`                                 |
| Pitch           | `s_pitch[v]`                 | −12..+12 st                                  | M0, 25 cells                                                            | 0                | "PITCH %+d"                       | `CMD_LOOPER_VOICE_FX 0x88 {voice, pan, pitch+24}`                                                                                              | `loop1`                                 |
| Pan             | `s_pan[v]`                   | 0..127 in 17 cells (0,8,…,120,127), 64 = C   | M1                                                                      | 64               | "PAN C" / "PAN L%u" / "PAN R%u"   | same frame                                                                                                                                     | `loop1`                                 |

AUX2 inside the menu toggles the SOUND / MIX (pitch/pan) page. AUX3 in the menu restores the built-in drum. Entry sends `CMD_LOOPER_VOICE_FX {0xFF, 1, 24}` ("looper owns track 3") and exit sends `{0xFF, 0, 24}` (`:274-278,547`; `sound_comm.c:2212-2215`).

### 5.3 Tempo

| Param   | Range                                      | Step                          | Default | Control                                                                                                                   | Wire                                                  |
| ------- | ------------------------------------------ | ----------------------------- | ------- | ------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------- |
| `s_bpm` | 60..400 (`LOOPER_BPM_MIN/MAX`, `:111-116`) | 2 BPM per M0 cell (171 cells) | 120     | AUX2 hold opens the editor. AUX2 tap jumps to the next preset above, every 20 BPM from 60 to 400, wrapping (`:1371-1397`) | `CMD_SET_BPM {lo,hi}` (debounced 80 ms, `:1130-1134`) |

The header comment "BPM editor (M0, 50..180)" (`mode_drum_looper.h:26`) is stale. BPM is saved in `loop1`.

Board B cascade: `CMD_LOOPER_CASCADE 0x1B {1}` on entry. M0 (4 detents) is slaved to M1 (16 detents). Board C beat pulses go to Board B as `CMD_BEAT_PULSE {step, vel}` (`:1433-1442`).

### 5.4 Persistence (`:137-159,359-467`)

One fixed-size blob, NVS `synth/loop1`, version 1. In order: version · `pattern[16]` · BPM u16 · current voice · then per voice (7 of each) drum bank index, volume, pan, pitch, source kind, source value u16, bank.

- **Saves** 1.5 s after a change (`:145,1103-1107`), and on leaving the mode if a change is pending (`:538-540`).
- **Restores** on every entry to the mode (`:485`). A wrong size, version or BPM range rejects the whole blob (`:435-440`). WAV banks are requested again (`:453-455,515-518`). The current voice is saved but reset to 0 on entry (`:495`).
- **Gap:** choosing a built-in drum in the sound menu (`:864-879`) or restoring the default with AUX3 (`:336-353`) does not mark the state for saving. Unless a later change saves it, the next entry brings back the old sound.

### 5.5 MIDI clock and transport

The setting is in §4.7. In External, Start and Continue both start a paused looper and Stop pauses it, as AUX3 would; the steps follow the disc, so Start does not return to step 1 of the page (`:1200-1221`). With the sound menu open, AUX3 means "restore the default drum", so a Start from the host does that to the selected voice and closes the menu (`:1014-1019,1223-1229`). In Send, PLAY sends Start on a step and PAUSE or leaving the mode sends Stop (`:542,1234,1258`).

### 5.6 Swing (not released yet)

From [md7_display pull request 14](https://github.com/moriarty486/md7_display/pull/14), tried on the unit 2026-12-30 and merged 2027-01-01. The rules are in `main/modes/looper_swing.h`.

- **Amount:** 50 to 75 %, the first 16th's share of each pair. 50, the default, is straight.
- **Control:** C# and D# step it down and up to the next even value, on the page and in the tempo editor. In the sound menu they stay the volume keys. "SWING n%" takes the title's place for 2 s after a press, and all the time the tempo editor is open; the two keys light with it.
- **Timing:** a step sounds when the disc reaches it, so Board A holds back `CMD_BEAT_PULSE` to Board B before every second step. It goes by the disc's step, not Board C's count, so nudging the disc doesn't move the swing. The delay is cut to leave the disc 50 ms for the next step: 75 % gives way above 150 BPM, 60 % above 240, and from 300 BPM the loop is straight.
- **Silent while the tempo is edited:** the tempo editor turns the cascade off, and Board B ignores `CMD_BEAT_PULSE` without it (page 07), so the loop stops until it closes.
- **Persistence:** its own key, NVS `synth/loop1sw` (u8), written with `loop1`. The blob is unchanged, so older firmware still reads the pattern.
- **SysEx:** id 46 of parameter page 4.

---

## 6. Beat & Sampler

File: `main/modes/mode_beat_sampler.c`. A 13-key kit (C..B + C-HIGH) maps keys to user WAV slots (258..359).

### 6.1 Model

| Concept     | Detail                                                                                                                                                                                                                                                   |
| ----------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Slot        | File record on Board C's SD (`load_info.json`): filename, trim, base pitch. 102 slots (`BS_SLOT_COUNT`, `:79`)                                                                                                                                           |
| Bank        | Board C playback buffer, pool **2..14** (0/1 = DJ decks, 15 spare) (`:76-78`). Allocated lazily per assigned slot with `CMD_SLOT_BANK_LOAD 0x6E {slot_lo, slot_hi, bank}` and freed with `CMD_SD_UNLOAD 0x63 {bank}`                                     |
| Kit         | `uint16_t s_key_slot[13]`, `BS_SLOT_EMPTY = 0xFFFF` (`main/ui/ui_beat_sampler.h:19-21`)                                                                                                                                                                  |
| Kit persist | **Board C SD manifest** via `CMD_KIT_SET 0x72 {13×slot(2)}`, read with `CMD_KIT_GET 0x70`, answered by `CMD_KIT_GET_RESP {ok, 13×slot}`. The legacy NVS blobs `kit13`..`kit13e` are read once for migration and then erased (`:80-85,185-238,1431-1460`) |
| Playback    | Entry sends `CMD_SAMPLER_MODE {1, 0xFF, keytrack=0}`. The kit map goes out as `CMD_SAMPLER_KIT 0x61 {13×{slot_lo, slot_hi, bank}}` (unassigned = 0xFFFF / 0xFF). Keys are sent as `CMD_KEYPRESS_BITS` (`:350-365,1125-1136`)                             |
| Slot names  | Synced from Board C with `CMD_SLOT_LIST_REQ 0x6C`, answered by `CMD_SLOT_LIST_RESP 0x6D`. RAM cache `s_slot_name[102][64]`                                                                                                                               |

### 6.2 Editable parameters

| Param            | UI                            | Range                               | Step                                                                  | Default                             | Control                                                                          | Wire                                                                                                                                                | Persist                                            |
| ---------------- | ----------------------------- | ----------------------------------- | --------------------------------------------------------------------- | ----------------------------------- | -------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------- |
| Kit cursor       | highlighted key               | 0..12                               | M0 detent (13)                                                        | 0                                   | M0                                                                               | —                                                                                                                                                   | RAM                                                |
| Octave           | "OCT"                         | −2..+2                              | M1 detent (5)                                                         | 0                                   | M1                                                                               | `CMD_SET_OCTAVE 0x36 {i8}` (`:1795-1801`)                                                                                                           | RAM (`s_sampler_octave`); 0 is re-asserted on exit |
| Key → slot       | kit pad label                 | 258..359 or empty                   | picker (SFX browser, passive, range 258..359)                         | —                                   | AUX2 opens the picker, AUX1 assigns, AUX3 clears                                 | `CMD_KIT_SET` + `CMD_SAMPLER_KIT`                                                                                                                   | SD                                                 |
| Slot ← WAV file  | loader                        | any SD WAV (dirs navigable)         | —                                                                     | —                                   | kit AUX1 opens the loader, loader AUX1 (release) opens the SD picker, AUX1 loads | `CMD_SD_LIST 0x41` / `CMD_SD_LIST_RESP`, then `CMD_SLOT_SET 0x6A {slot(2), len, path}`, answered by `CMD_SLOT_SET_RESP`                             | SD                                                 |
| Trim start/end   | Waveform Trim page            | frames 0..`frames`, minimum gap 64  | M0 = start, M1 = end; one turn sweeps the visible window (`:796-800`) | stored value (`CMD_SLOT_INFO_RESP`) | loader AUX1 hold opens it; AUX1 saves; AUX2 goes back; AUX3 zooms ×1/×2/×4/×8    | `CMD_TRIM_SET 0x68 {slot(2), start(4), end(4)}`, answered by `CMD_TRIM_SET_RESP`                                                                    | SD                                                 |
| Waveform preview | —                             | `SOUND_COMM_WF_MAX_BUCKETS` buckets | —                                                                     | —                                   | —                                                                                | `CMD_WAVEFORM 0x66`, answered by `CMD_WAVEFORM_RESP` chunks                                                                                         | —                                                  |
| Mic input gain   | MIC page                      | 0..100 %                            | M1 notch (101)                                                        | 50 (= 2× capture gain)              | loader AUX3 opens the mic page                                                   | `CMD_SET_MIC_VOL 0x76 {pct}`                                                                                                                        | NVS `synth/mic_vol`                                |
| Mic record       | MIC page                      | —                                   | —                                                                     | —                                   | AUX1 start / stop&save; AUX2 cancel                                              | `CMD_MIC_REC 0x74 {1 start, 0 stop, 2 status, 3 clear, 4 cancel+delete}`, answered by `CMD_MIC_RESP`. The take is then assigned with `CMD_SLOT_SET` | SD                                                 |
| Base pitch       | see §2.1.1 (same slot record) |                                     |                                                                       |                                     |                                                                                  | `CMD_SLOT_PITCH_SET`                                                                                                                                | SD                                                 |

---

## 7. Turntable (`SYNTH_MODE_DJ_MIXER`)

File: `main/modes/mode_dj_mixer.c`. One deck (`TT_DECK 0`).

| Param                         | Range        | Step                                          | Default                                 | Control                      | Wire                                                                                                                                                | Persist               |
| ----------------------------- | ------------ | --------------------------------------------- | --------------------------------------- | ---------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------- |
| Pitch `s_pitch_pct`           | −50..+50 %   | 1 % (101 detents, centre notch 50) (`:45-50`) | 0 (snapped on entry)                    | M0. E key resets to 0        | sets the platter target velocity: Board B `CMD_SET_MOTOR_VELOCITY` (200 °/s × (1 + pct/100)). Board C follows the measured disc speed               | RAM                   |
| File                          | SD root WAVs | next/prev                                     | —                                       | AUX1 / D / D# / AUX2 browser | `CMD_SD_LIST`, then `CMD_DJ_LOAD 0x55 {deck, len, name}`                                                                                            | RAM (`s_loaded_name`) |
| Platter on/off                | bool         | —                                             | off                                     | AUX3 / C / C-HIGH            | `CMD_DJ_TRANSPORT 0x56`, `CMD_DJ_RATE 0x5A {deck, rate_pm(i16 BE)}` (1000 = 33⅓ RPM, max 2500), `CMD_DJ_POS 0x5B {deck, Δcdeg(i32 BE)}` every 50 ms | RAM                   |
| Deck stop                     | —            | —                                             | —                                       | C#                           | `CMD_DJ_TRANSPORT {0, 0}`                                                                                                                           | —                     |
| Crossfader / Master / EQ tilt | 0..100       | —                                             | **fixed** 0 / 100 / 50 (`:524-526,553`) | none                         | `CMD_DJ_MIX 0x57 {DJ_MIX_CROSSFADER=0 / MASTER=1 / EQ_TILT=2, v}`                                                                                   | —                     |

---

## 8. SFX browser — `sound_fx_t` (legacy)

The browser itself is described in §2.1. The protocol header still defines the 25-entry `sound_fx_t` (`proto:352-394`), but **Board A never uses it**. `CMD_SET_SOUND_FX` carries the AMY patch number (0..257), not this enum.

| Value | Enum                          | Value | Enum                            |
| ----: | ----------------------------- | ----: | ------------------------------- |
|     0 | `SOUND_FX_MULTISAW_SAW`       |    13 | `SOUND_FX_EPIANO_WURLI`         |
|     1 | `SOUND_FX_MULTISAW_SINE`      |    14 | `SOUND_FX_EPIANO_VOX_AHH`       |
|     2 | `SOUND_FX_MULTISAW_TRIANGLE`  |    15 | `SOUND_FX_EASYSYNTH_VIBRAPHONE` |
|     3 | `SOUND_FX_MULTISAW_SQUARE`    |    16 | `SOUND_FX_EPIANO_ACOUSTIC`      |
|     4 | `SOUND_FX_FMSYNTH_EPIANO`     |    17 | `SOUND_FX_EASYSYNTH_HARP`       |
|     5 | `SOUND_FX_FMSYNTH_BELL`       |    18 | `SOUND_FX_EPIANO_HUMMING`       |
|     6 | `SOUND_FX_EPIANO_PIANO`       |    19 | `SOUND_FX_MULTISAW_ROBBO`       |
|     7 | `SOUND_FX_EPIANO_STRINGS`     |    20 | `SOUND_FX_MULTISAW_SHUTTER`     |
|     8 | `SOUND_FX_MULTISAW_JUNO_POLY` |    21 | `SOUND_FX_MULTISAW_SAWSQUARE`   |
|     9 | `SOUND_FX_EPIANO_FLUTE`       |    22 | `SOUND_FX_ORGAN_JAZZ`           |
|    10 | `SOUND_FX_EASYSYNTH_BRASS`    |    23 | `SOUND_FX_ORGAN_FULL`           |
|    11 | `SOUND_FX_EPIANO_OCEAN_PAD`   |    24 | `SOUND_FX_ORGAN_SOFT`           |
|    12 | `SOUND_FX_EASYSYNTH_CLARINET` |       |                                 |

Other unused protocol enums: `sound_preset_t` (`PRESET_ANALOG=0, PRESET_FM, PRESET_SAMPLER`), `effect_type_t` (`EFFECT_REVERB=0, EFFECT_DELAY, EFFECT_CHORUS, EFFECT_FILTER, EFFECT_TREMOLO, EFFECT_FLANGER`), `looper_action_t` (`LOOPER_RECORD=0, LOOPER_PLAY, LOOPER_STOP, LOOPER_OVERDUB, LOOPER_CLEAR`). None of them is referenced by Board A.

---

## 9. MIDI / USB page

File: `main/modes/mode_midi.c`, enums in `main/ui/ui_midi_page.h:14-42`. The page is driven by the keys and AUX buttons, not the knobs: AUX1 / C = row down, AUX2 / C# = row up, AUX3 / D# = value +1, D = value −1. Every change calls `save_config()` (writes all keys) and `push_cfg_to_c()` (`:241-279`).

| Row (`midi_row_t`)    | UI label       | Values                                                                                                                                                                                     | Default    | Wire                                                           | NVS `md7midi/…` (u8) |
| --------------------- | -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------- | -------------------------------------------------------------- | -------------------- |
| `MIDI_ROW_BLE=0`      | "Bluetooth"    | 0/1. Shows "Off/Starting/Advertise/Linked", or "--" when stale                                                                                                                             | 0          | `CMD_MIDI_CFG 0x7C {flags: bit0 BLE, bit1 USB, channel}`       | `ble`                |
| `MIDI_ROW_USB=1`      | "USB"          | 0/1. Shows "Off/No host/Ready/Loading". **BLE and USB are mutually exclusive** (`row_locked`, `:170-175`). Toggling reboots Board C                                                        | 0          | same                                                           | `usb`                |
| `MIDI_ROW_CHANNEL=2`  | "MIDI Channel" | 1..16                                                                                                                                                                                      | 1          | same                                                           | `ch`                 |
| `MIDI_ROW_M0_MOTOR=3` | "M0 Control"   | `MIDI_MOTOR_DETENT_101=0` "Detents 101", `MIDI_MOTOR_DETENT_9=1` "Detents 9", `MIDI_MOTOR_FREE=2` "Free spin", `MIDI_MOTOR_SPRING=3` "Spring return", `MIDI_MOTOR_CLICKS_24=4` "Clicks 24" | DETENT_101 | Board B `CMD_SET_MOTOR_MODE/DETENTS` (`apply_law`, `:177-199`) | `m0m`                |
| `MIDI_ROW_M0_PC=4`    | "M0 Feature"   | `MIDI_PC_OFF=0` "Off", `MIDI_PC_WHEEL=1` "Scroll Y", `MIDI_PC_SCROLL_X=2` "Scroll X", `MIDI_PC_POINTER=3` "Pointer X", `MIDI_PC_CC_VOL=4` "MIDI CC7"                                       | OFF        | see below                                                      | `m0p`                |
| `MIDI_ROW_M1_MOTOR=5` | "M1 Control"   | as M0                                                                                                                                                                                      | DETENT_101 | Board B                                                        | `m1m`                |
| `MIDI_ROW_M1_PC=6`    | "M1 Feature"   | as M0                                                                                                                                                                                      | OFF        | see below                                                      | `m1p`                |

PC actions are pumped in **every mode** (`main/core/synthesizer_app.c:2652-2653`):

- Scroll: `CMD_MIDI_HID 0x7D {0, dx, dy}`, one unit per 6°.
- Pointer: `CMD_MIDI_HID {1, px, 0}`, 1.5° per pixel.
- CC7: `CMD_MIDI_CC 0x62 {7, angle/360·127}`, rate-limited to 100 ms.

(`mode_midi.c:515-576`.) M0's angle is offset by 180° (`m0_user_deg`). The motor law applies only on the MIDI page; other modes use their own motor table.

Status: `CMD_MIDI_STATUS_REQ 0x7E` every 250 ms, answered by `CMD_MIDI_STATUS 0x7F {ble, usb, adv, conn, mounted, ch, notes(2)}`. Stale after 800 ms.

The keys on this page are page controls and send no notes. The page has no MIDI transport (start/stop/clock) and no program-change settings. Newer firmware has a MIDI Clock row in Settings (§4.7).

---

## 10. Settings

File: `main/modes/mode_settings.c`. Rows `SETTINGS_ITEM_COUNT 5` (`:29-41`). M0 = cursor (5 detents), M1 = value (101 detents, 0..100). AUX1 (or C#) acts on the row. Entering Settings mutes Board C (`CMD_SET_MUTE {1}`), turns the LEDs off and snaps both motors to zero. Leaving calls `synth_state_save_presets` and unmutes (`main/core/synthesizer_app.c:2098-2105,2221-2232`).

| Row                     | UI                  | Var                 | Range  | Default | Control                                      | Wire                                                            | Persist                                     |
| ----------------------- | ------------------- | ------------------- | ------ | ------- | -------------------------------------------- | --------------------------------------------------------------- | ------------------------------------------- |
| 0 `SET_ROW_USB_AUDIO`   | "USB-Audio" ON/OFF  | `usb_audio_enabled` | bool   | OFF     | AUX1 / C# toggle                             | `CMD_SET_USB_AUDIO 0x53 {en}` (Board C persists it and reboots) | NVS `synth/usb_audio` u8                    |
| 1 `SET_ROW_DUAL_OUT`    | "Dual Out" ON/OFF   | `dual_out_enabled`  | bool   | OFF     | AUX1 / C# toggle                             | `CMD_SET_DUAL_OUT 0x89 {en}`                                    | NVS `synth/dual_out` u8                     |
| 2 `SET_ROW_LED`         | "LED Bright" "%u%%" | `led_brightness`    | 0..100 | 80      | M1 notch                                     | local (WS2812)                                                  | NVS `synth/led_bright` u8 (deferred 600 ms) |
| 3 `SET_ROW_CALIBRATION` | "Disc Notch Zero"   | —                   | —      | —       | AUX1 / C-HIGH frees both motors; Fn confirms | Board B `CMD_CALIBRATE_ZERO 0x18`                               | Board B                                     |
| 4 `SET_ROW_DIAGNOSTICS` | "Diagnostics"       | —                   | —      | —       | AUX1 / C#                                    | see §11                                                         | —                                           |

**Since firmware 1.0.5** (display `5d9a887c`, `main/modes/mode_settings.c:35-60`) there are seven rows, and some have new names:

| Row | Name before 1.0.5 | Name since          |
| --: | ----------------- | ------------------- |
|   0 | USB-Audio         | USB-Audio           |
|   1 | Dual Out          | Dual Audio Output   |
|   2 | LED Bright        | LED Brightness      |
|   3 | Disc Notch Zero   | Set Disc Zero Point |
|   4 | Diagnostics       | Diagnostics         |
|   5 | Firmware          | Firmware Update     |
|   6 | MIDI Clock        | Developer           |

- **Developer** opens a page of its own with two rows, MIDI Clock and Debug Mode. M0 picks the row, AUX1 changes it, and AUX2 or Fn goes back (`:507-512`).
- **The list scrolls.** Rows are 35 px apart in a clipped 142 px viewport, which keeps the chosen row in the middle, so up to four rows can be read in full and the one at an edge may be cut off (`:64-82,210-216`). Each row is two bare labels, its name and its value; only the chosen row has a box behind it. The "AUX1 = act" line is gone.

The mic gain row was moved to the Beat & Sampler MIC page (§6.2). It is the same `mic_vol` value. At boot Board A replays SPK/HP/USB volume, mic vol, usb_audio and dual_out to Board C (`main/core/synthesizer_app.c:3186-3202`).

---

## 11. Diagnostics (Settings → Diagnostics)

File: `main/modes/mode_diag.[ch]`. This is a factory self-test with no persistent or user state. Steps (`diag_step_t`): `DIAG_STEP_KEYS=0, DIAG_STEP_SCREEN, DIAG_STEP_RGB, DIAG_STEP_USB, DIAG_STEP_CODEC, DIAG_STEP_TONE, DIAG_STEP_MOTOR, DIAG_STEP_MOTOR_DRIVE, DIAG_STEP_SD`. Fn cycles the checks, C-HIGH runs one, and holding AUX2 exits.

Wire: `CMD_DIAG_CODEC 0x84`, `CMD_DIAG_TONE 0x85 {freq_lo, freq_hi, dur_10ms}` (880 Hz), `CMD_DIAG_SD 0x86 {size}`, Board B `CMD_DIAG_MOTOR 0x20` / `CMD_DIAG_MOTOR_DRIVE 0x21`.

---

## 12. Complete NVS map (Board A)

NVS partition: default. `nvs_flash_init` runs at `main/core/synthesizer_app.c:2963-2975` and erases the partition on `NO_FREE_PAGES` / `NEW_VERSION_FOUND`.

| Namespace | Key                                             | Type        | Meaning / range                                          | Default        | Written by                                                     | Read by                        |
| --------- | ----------------------------------------------- | ----------- | -------------------------------------------------------- | -------------- | -------------------------------------------------------------- | ------------------------------ |
| `synth`   | `cur_mode`                                      | u8          | `synth_mode_t` 0..7                                      | (Free Play)    | `synthesizer_app_set_mode` `synthesizer_app.c:2254-2257`       | boot `:2991-3006`              |
| `synth`   | `sound_fx`                                      | u16         | patch/slot 0..359                                        | 0              | `sfx_save_to_nvs` `mode_sfx.c:469-478` (browser close)         | `sfx_load_from_nvs` `:455-467` |
| `synth`   | `cur_preset`                                    | u8          | legacy preset 0..7                                       | 0              | `synth_state_save_presets` `synth_state.c:211` (Settings exit) | `:108-111`                     |
| `synth`   | `volume`                                        | u8          | legacy master vol 0..127 (never applied)                 | 100            | `:212`                                                         | `:113-116`                     |
| `synth`   | `octave`                                        | i8          | −2..+2 (overridden to 0 at boot)                         | 0              | `:213`                                                         | `:119-122`                     |
| `synth`   | `muted`                                         | u8          | bool (loaded, never applied)                             | 0              | `:214`                                                         | `:125-128`                     |
| `synth`   | `led_bright`                                    | u8          | 0..100 %                                                 | 80             | `:217,267`                                                     | `:131-132`                     |
| `synth`   | `spk_vol`                                       | u8          | 0..100 active-mode mirror                                | 80             | `:218,268`                                                     | `:134-135`                     |
| `synth`   | `hp_vol`                                        | u8          | 0..100 active-mode mirror                                | 60             | `:219,269`                                                     | `:137-138`                     |
| `synth`   | `usb_vol`                                       | u8          | 0..100 active-mode mirror                                | 100            | `:220,270`                                                     | `:140-141`                     |
| `synth`   | `mic_vol`                                       | u8          | 0..100 USB mic gain                                      | 50             | `:221,271`                                                     | `:143-144`                     |
| `synth`   | `usb_audio`                                     | u8          | bool, Board C USB-audio host role                        | 0              | `:222,272`                                                     | `:146-147`                     |
| `synth`   | `dual_out`                                      | u8          | bool                                                     | 0              | `:223,273`                                                     | `:149-150`                     |
| `synth`   | `mode_spk_vol`                                  | blob[8] u8  | per-mode speaker %                                       | 80 each        | `:224,274`                                                     | `:155`                         |
| `synth`   | `mode_hp_vol`                                   | blob[8] u8  | per-mode headphone %                                     | 60 each        | `:225,275`                                                     | `:160`                         |
| `synth`   | `mode_usb_vol`                                  | blob[8] u8  | per-mode USB %                                           | 100 each       | `:226,276`                                                     | `:165`                         |
| `synth`   | `p0_rev`…`p7_rev`                               | u8          | legacy preset reverb 0..127                              | table          | `:232-233`                                                     | `:176-177`                     |
| `synth`   | `p0_cho`…`p7_cho`                               | u8          | legacy chorus                                            | table          | `:235-236`                                                     | `:179-180`                     |
| `synth`   | `p0_dly`…`p7_dly`                               | u8          | legacy delay                                             | table          | `:238-239`                                                     | `:182-183`                     |
| `synth`   | `p0_cut`…`p7_cut`                               | u8          | legacy cutoff                                            | table          | `:241-242`                                                     | `:185-186`                     |
| `synth`   | `p0_res`…`p7_res`                               | u8          | legacy resonance                                         | table          | `:244-245`                                                     | `:188-189`                     |
| `synth`   | `kit13`, `kit13b`, `kit13c`, `kit13d`, `kit13e` | blob        | legacy B&S kit (v1..v5); migration read, then **erased** | —              | — (erase only, `mode_beat_sampler.c:228-238`)                  | `:185-226`                     |
| `md7midi` | `ble`                                           | u8          | 0/1                                                      | 0              | `save_config` `mode_midi.c:141-152`                            | `load_config` `:120-139`       |
| `md7midi` | `usb`                                           | u8          | 0/1                                                      | 0              | same                                                           | same                           |
| `md7midi` | `ch`                                            | u8          | 1..16                                                    | 1              | same                                                           | same                           |
| `md7midi` | `m0m`                                           | u8          | `midi_motor_law_t` 0..4                                  | 0 (DETENT_101) | same                                                           | same                           |
| `md7midi` | `m0p`                                           | u8          | `midi_pc_action_t` 0..4                                  | 0 (OFF)        | same                                                           | same                           |
| `md7midi` | `m1m`                                           | u8          | 0..4                                                     | 0              | same                                                           | same                           |
| `md7midi` | `m1p`                                           | u8          | 0..4                                                     | 0              | same                                                           | same                           |
| `synth`   | `seq1`                                          | blob ≤10 KB | sequencer song, version 2 (§4.6)                         | (none)         | `seq_state_save` `mode_sequencer.c:1945-2018`                  | `seq_state_load` `:2020-2140`  |
| `synth`   | `loop1`                                         | blob        | drum looper state, version 1 (§5.4)                      | (none)         | `looper_state_save` `mode_drum_looper.c:376-405`               | `looper_state_load` `:427-467` |
| `md7midi` | `clk`                                           | u8          | 0 Internal, 1 Send, 2 External (§4.7)                    | 0              | `midi_clock_set_mode` `midi_clock.c:53-69`                     | `load` `:34-45`                |

The `synth` namespace has about 60 keys. `synth_state_save_presets` writes all of its own (and commits) on every Settings exit. The last three rows above were added from display `39b57053`; it does not write them.

**State stored on Board C SD (`load_info.json`), owned by Board C, read and written by A over UART:** slot file records (258..359: filename, trim start/end, base semi/cents), the B&S key→slot kit, and mic recordings.

---

## 13. Editor relevance

### 13.1 Good editor candidates (persistent, user-meaningful)

| State                                                        | Where                | Read path today                      | Write path today                                                                                          |
| ------------------------------------------------------------ | -------------------- | ------------------------------------ | --------------------------------------------------------------------------------------------------------- |
| Current patch / slot                                         | NVS `synth/sound_fx` | NVS only (no UART query)             | `CMD_SET_SOUND_FX` / `CMD_SLOT_PATCH_ARM`, but Board A's NVS is not updated unless the SFX browser closes |
| User slot library (102 slots: file, trim, tune)              | Board C SD           | `CMD_SLOT_LIST_REQ`, `CMD_SLOT_INFO` | `CMD_SLOT_SET`, `CMD_TRIM_SET`, `CMD_SLOT_PITCH_SET`                                                      |
| Beat & Sampler kit (13 × slot)                               | Board C SD           | `CMD_KIT_GET`                        | `CMD_KIT_SET` (+ `CMD_SAMPLER_KIT` for live playback)                                                     |
| Per-mode volumes (3 × 8), LED, mic gain, USB-audio, dual-out | NVS `synth`          | NVS                                  | `CMD_SET_*_VOL`, `CMD_SET_DUAL_OUT`, `CMD_SET_USB_AUDIO`, `CMD_SET_MIC_VOL`                               |
| MIDI config (transport, channel, knob laws, PC actions)      | NVS `md7midi`        | NVS / `CMD_MIDI_STATUS`              | `CMD_MIDI_CFG` (Board B law on A only)                                                                    |
| Sequencer song (§4.6)                                        | NVS `synth/seq1`     | none                                 | none                                                                                                      |
| Drum Looper state (§5.4)                                     | NVS `synth/loop1`    | none                                 | none                                                                                                      |

### 13.2 Candidates that need new persistence first (RAM only today)

| State                                                                 | Why it matters                | What's missing                                                                                                                                                                                                |
| --------------------------------------------------------------------- | ----------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Free Play sound params (FILT, RES, ENV, KBD, TYPE, MOD, VIB, A/D/S/R) | the core "patch edit" surface | No per-patch storage, no readback of AMY patch values, defaults are display only. An editor patch format = {base patch 0..257, 11 × u8 overrides, filter type 0..3}. Board C also needs a "get param" command |
| Free Play disc mode + arp BPM 40..240                                 | performance prefs             | RAM only                                                                                                                                                                                                      |
| Turntable pitch, loaded file                                          |                               | RAM only                                                                                                                                                                                                      |

### 13.3 Runtime only (not editor material)

Octave (−2..+2, forced to 0 at boot), BEND, held notes, transport states, track heads, popups/cursors, VU/waveform streams, motor angles and notches, DJ platter rate and position, mic level, Board C status.

### 13.4 Gaps, inconsistencies and likely bugs

1. **Most `param_id_t` values are never sent.** The 0x0A-0x0D slots (ARP_MODE, ARP_OCTAVES, SOUND_C1, SOUND_C2), MOTOR0/1_ASSIGN, FX_TYPE (0x01) and FX_FEEDBACK (0x04) have no sender. PARAM_VOLUME (0x00) is sent only by the uncalled `synth_state_set_master_volume`. FX_MIX, FX_TIME and FX_RATE are sent only by the legacy boot recall (§2.5), and that recall fires before Board C is ready. **Reverb, chorus and delay have no live UI at all.**
2. **`CMD_SET_BPM` byte order.** `proto:70` says `bpm_hi, bpm_lo`, but `sound_comm_set_bpm` sends `{lo, hi}` (`sound_comm.c:1901`). Confirm what Board C parses before an editor relies on the header.
3. **`CMD_SAMPLER_MODE` length.** The header documents `enabled + bank` (2 bytes). Board A sends 3 bytes (`+ keytrack`) (`sound_comm.c:921-927`).
4. **Header comments contradict the code.** `CMD_SET_SOUND_FX` says "0-257", but Board A sends slots up to 359 only through `CMD_SLOT_PATCH_ARM`. The looper header says BPM 50..180 and 12 drums, but the code has 60..400 and 21. `mode_sfx.c:38` says 12 detents, but the code uses 36. The motor table comment says "258 patches".
5. **The Free Play parameter display is not the sound.** `s_pval` defaults (FILT 127, RES 64, …) are shown before any value has been sent, and patch changes don't reset or re-send them. After a patch change, the panel shows stale overrides that Board C has probably discarded (depending on how AMY reloads the patch).
6. **Legacy `synth` keys are dead weight.** `cur_preset`, `volume`, `muted`, `octave` and `p*_*` (45 keys) are written on every Settings exit but have no effect (octave is forced to 0, muted and volume are never applied).
7. **The per-mode volume blob size is tied to `SYNTH_MODE_COUNT`.** Adding a mode makes `len != sizeof` and silently resets every volume (`synth_state.c:154-168`).
8. **Settings AUX LED hints use stale row numbers.** The code lights AUX1 for cursor 0 or ≥ 2, assuming "Disc Notch Zero 2, Diagnostics 3". The real rows are USB-Audio 0, Dual Out 1, LED 2, Calibration 3, Diagnostics 4. Dual Out (row 1) has an action but stays unlit, and LED Bright (row 2, M1 only) is lit (`synthesizer_app.c:1778-1783`).
9. **The MIDI PC actions are not loaded at boot.** `load_config()` runs only on `midi_mode_enter`, so `midi_mode_hid_pump` uses the static defaults (Off) in other modes until the MIDI page has been opened once after power-up. `CMD_MIDI_CFG` is also pushed only from that page.
10. **Sequencer drum pads are lost on restart** (display `39b57053`). `seq_state_load` turns any kit kind above `SEQ_KIT_WAV` (1) into NONE (`mode_sequencer.c:2072-2074`), but `SEQ_KIT_DRUM` is 2 (`proto:511-515`). The save writes the kind unchanged (`:1969`), so the blob still holds the pads until the next save overwrites them.
11. **`synth_state_poll_octave(fwd)` never forwards.** Only Free Play has `track_octave = true`, and Free Play passes `fwd = false`. Beat & Sampler sends its own `CMD_SET_OCTAVE`, so the forward path is dead.
12. **Dead modules and APIs:** Chord mode (unreachable), Effects/Motor Assign pages, `note_mapper` + `synth_state_note_on/off` (motor torque mapping, no callers), `freeplay_patch_next/prev`, `sound_comm_play_chord*`, `sound_comm_seq_note`, `sound_comm_schedule_drum`, `sound_comm_sd_load`, `sound_comm_set_sustain`, `sound_comm_sd_list_presets`.
13. **Fixed velocity.** The key scanner always sends velocity 100. Velocity fields in the sequencer events and the protocol carry only 100 (or the strum/arp constants).
14. **Board C owns no readback for A-side settings.** An editor connected to Board C (USB) cannot read Board A's NVS today. The settings Board C mirrors (volumes, dual-out, usb-audio, MIDI cfg) are the only ones it could report.
15. **Restored sequencer track FX are shown but not sent** (display `39b57053`). `fx_touched` is neither saved (`mode_sequencer.c:1967`) nor set on restore (`:2059`), and `send_track_fx` skips untouched parameters (`:448`). ATK, LPF, HPF, REL and PAN therefore stay at Board C's values until each one is changed again (`:986-989`). PITCH is unaffected, as Board A applies it.

---

## Appendix A — AMY patch names (`main/core/patch_names.h`, `s_patch_names[258]`)

Index = `CMD_SET_SOUND_FX` id = sequencer NOTES `patch`. Banks: 0-127 Juno-106, 128-255 DX7, 256 piano, 257 AMYboard. User slots 258-359 are named from Board C's SD manifest and are not in this table.

|   # | Bank     | Name                               |
| --: | -------- | ---------------------------------- |
|   0 | Juno-106 | Juno A11 Brass Set 1               |
|   1 | Juno-106 | Juno A12 Brass Swell               |
|   2 | Juno-106 | Juno A13 Trumpet                   |
|   3 | Juno-106 | Juno A14 Flutes                    |
|   4 | Juno-106 | Juno A15 Moving Strings            |
|   5 | Juno-106 | Juno A16 Brass & Strings           |
|   6 | Juno-106 | Juno A17 Choir                     |
|   7 | Juno-106 | Juno A18 Piano I                   |
|   8 | Juno-106 | Juno A21 Organ I                   |
|   9 | Juno-106 | Juno A22 Organ II                  |
|  10 | Juno-106 | Juno A23 Combo Organ               |
|  11 | Juno-106 | Juno A24 Calliope                  |
|  12 | Juno-106 | Juno A25 Donald Pluck              |
|  13 | Juno-106 | Juno A26 Celeste* (1 oct.up)       |
|  14 | Juno-106 | Juno A27 Elect. Piano I            |
|  15 | Juno-106 | Juno A28 Elect. Piano II           |
|  16 | Juno-106 | Juno A31 Clock Chimes* (1 oct. up) |
|  17 | Juno-106 | Juno A32 Steel Drums               |
|  18 | Juno-106 | Juno A33 Xylophone                 |
|  19 | Juno-106 | Juno A34 Brass III                 |
|  20 | Juno-106 | Juno A35 Fanfare                   |
|  21 | Juno-106 | Juno A36 String III                |
|  22 | Juno-106 | Juno A37 Pizzicato                 |
|  23 | Juno-106 | Juno A38 High Strings              |
|  24 | Juno-106 | Juno A41 Bass clarinet             |
|  25 | Juno-106 | Juno A42 English Horn              |
|  26 | Juno-106 | Juno A43 Brass Ensemble            |
|  27 | Juno-106 | Juno A44 Guitar                    |
|  28 | Juno-106 | Juno A45 Koto                      |
|  29 | Juno-106 | Juno A46 Dark Pluck                |
|  30 | Juno-106 | Juno A47 Funky I                   |
|  31 | Juno-106 | Juno A48 Synth Bass I (unison)     |
|  32 | Juno-106 | Juno A51 Lead I                    |
|  33 | Juno-106 | Juno A52 Lead II                   |
|  34 | Juno-106 | Juno A53 Lead III                  |
|  35 | Juno-106 | Juno A54 Funky II                  |
|  36 | Juno-106 | Juno A55 Synth Bass II             |
|  37 | Juno-106 | Juno A56 Funky III                 |
|  38 | Juno-106 | Juno A57 Thud Wah                  |
|  39 | Juno-106 | Juno A58 Going Up                  |
|  40 | Juno-106 | Juno A61 Piano II                  |
|  41 | Juno-106 | Juno A62 Clav                      |
|  42 | Juno-106 | Juno A63 Frontier Organ            |
|  43 | Juno-106 | Juno A64 Snare Drum (unison)       |
|  44 | Juno-106 | Juno A65 Tom Toms (unison)         |
|  45 | Juno-106 | Juno A66 Timpani (unison)          |
|  46 | Juno-106 | Juno A67 Shaker                    |
|  47 | Juno-106 | Juno A68 Synth Pad                 |
|  48 | Juno-106 | Juno A71 Sweep I                   |
|  49 | Juno-106 | Juno A72 Pluck Sweep               |
|  50 | Juno-106 | Juno A73 Repeater                  |
|  51 | Juno-106 | Juno A74 Sweep II                  |
|  52 | Juno-106 | Juno A75 Pluck Bell                |
|  53 | Juno-106 | Juno A76 Dark Synth Piano          |
|  54 | Juno-106 | Juno A77 Sustainer                 |
|  55 | Juno-106 | Juno A78 Wah Release               |
|  56 | Juno-106 | Juno A81 Gong (play low chords)    |
|  57 | Juno-106 | Juno A82 Resonance Funk            |
|  58 | Juno-106 | Juno A83 Drum Booms* (1 oct. down) |
|  59 | Juno-106 | Juno A84 Dust Storm                |
|  60 | Juno-106 | Juno A85 Rocket Men                |
|  61 | Juno-106 | Juno A86 Hand Claps                |
|  62 | Juno-106 | Juno A87 FX Sweep                  |
|  63 | Juno-106 | Juno A88 Caverns                   |
|  64 | Juno-106 | Juno B11 Strings                   |
|  65 | Juno-106 | Juno B12 Violin                    |
|  66 | Juno-106 | Juno B13 Chorus Vibes              |
|  67 | Juno-106 | Juno B14 Organ 1                   |
|  68 | Juno-106 | Juno B15 Harpsichord 1             |
|  69 | Juno-106 | Juno B16 Recorder                  |
|  70 | Juno-106 | Juno B17 Perc. Pluck               |
|  71 | Juno-106 | Juno B18 Noise Sweep               |
|  72 | Juno-106 | Juno B21 Space Chimes              |
|  73 | Juno-106 | Juno B22 Nylon Guitar              |
|  74 | Juno-106 | Juno B23 Orchestral Pad            |
|  75 | Juno-106 | Juno B24 Bright Pluck              |
|  76 | Juno-106 | Juno B25 Organ Bell                |
|  77 | Juno-106 | Juno B26 Accordion                 |
|  78 | Juno-106 | Juno B27 FX Rise 1                 |
|  79 | Juno-106 | Juno B28 FX Rise 2                 |
|  80 | Juno-106 | Juno B31 Brass                     |
|  81 | Juno-106 | Juno B32 Helicopter                |
|  82 | Juno-106 | Juno B33 Lute                      |
|  83 | Juno-106 | Juno B34 Chorus Funk               |
|  84 | Juno-106 | Juno B35 Tomita                    |
|  85 | Juno-106 | Juno B36 FX Sweep 1                |
|  86 | Juno-106 | Juno B37 Sharp Reed                |
|  87 | Juno-106 | Juno B38 Bass Pluck                |
|  88 | Juno-106 | Juno B41 Resonant Rise             |
|  89 | Juno-106 | Juno B42 Harpsichord 2             |
|  90 | Juno-106 | Juno B43 Dark Ensemble             |
|  91 | Juno-106 | Juno B44 Contact Wah               |
|  92 | Juno-106 | Juno B45 Noise Sweep 2             |
|  93 | Juno-106 | Juno B46 Glassy Wah                |
|  94 | Juno-106 | Juno B47 Phase Ensemble            |
|  95 | Juno-106 | Juno B48 Chorused Bell             |
|  96 | Juno-106 | Juno B51 Clav                      |
|  97 | Juno-106 | Juno B52 Organ 2                   |
|  98 | Juno-106 | Juno B53 Bassoon                   |
|  99 | Juno-106 | Juno B54 Auto Release Noise Sweep  |
| 100 | Juno-106 | Juno B55 Brass Ensemble            |
| 101 | Juno-106 | Juno B56 Ethereal                  |
| 102 | Juno-106 | Juno B57 Chorus Bell 2             |
| 103 | Juno-106 | Juno B58 Blizzard                  |
| 104 | Juno-106 | Juno B61 E. Piano with Tremolo     |
| 105 | Juno-106 | Juno B62 Clarinet                  |
| 106 | Juno-106 | Juno B63 Thunder                   |
| 107 | Juno-106 | Juno B64 Reedy Organ               |
| 108 | Juno-106 | Juno B65 Flute / Horn              |
| 109 | Juno-106 | Juno B66 Toy Rhodes                |
| 110 | Juno-106 | Juno B67 Surf's Up                 |
| 111 | Juno-106 | Juno B68 OW Bass                   |
| 112 | Juno-106 | Juno B71 Piccolo                   |
| 113 | Juno-106 | Juno B72 Melodic Taps              |
| 114 | Juno-106 | Juno B73 Meow Brass                |
| 115 | Juno-106 | Juno B74 Violin (high)             |
| 116 | Juno-106 | Juno B75 High Bells                |
| 117 | Juno-106 | Juno B76 Rolling Wah               |
| 118 | Juno-106 | Juno B77 Ping Bell                 |
| 119 | Juno-106 | Juno B78 Brassy Organ              |
| 120 | Juno-106 | Juno B81 Low Dark Strings          |
| 121 | Juno-106 | Juno B82 Piccolo Trumpet           |
| 122 | Juno-106 | Juno B83 Cello                     |
| 123 | Juno-106 | Juno B84 High Strings              |
| 124 | Juno-106 | Juno B85 Rocket Men                |
| 125 | Juno-106 | Juno B86 Forbidden Planet          |
| 126 | Juno-106 | Juno B87 Froggy                    |
| 127 | Juno-106 | Juno B88 Owgan                     |
| 128 | DX7      | DX7 BRASS 1                        |
| 129 | DX7      | DX7 BRASS 2                        |
| 130 | DX7      | DX7 BRASS 3                        |
| 131 | DX7      | DX7 STRINGS 1                      |
| 132 | DX7      | DX7 STRINGS 2                      |
| 133 | DX7      | DX7 STRINGS 3                      |
| 134 | DX7      | DX7 ORCHESTRA                      |
| 135 | DX7      | DX7 PIANO 1                        |
| 136 | DX7      | DX7 PIANO 2                        |
| 137 | DX7      | DX7 PIANO 3                        |
| 138 | DX7      | DX7 E.PIANO 1                      |
| 139 | DX7      | DX7 GUITAR 1                       |
| 140 | DX7      | DX7 GUITAR 2                       |
| 141 | DX7      | DX7 SYN-LEAD 1                     |
| 142 | DX7      | DX7 BASS 1                         |
| 143 | DX7      | DX7 BASS 2                         |
| 144 | DX7      | DX7 E.ORGAN 1                      |
| 145 | DX7      | DX7 PIPES 1                        |
| 146 | DX7      | DX7 HARPSICH 1                     |
| 147 | DX7      | DX7 CLAV 1                         |
| 148 | DX7      | DX7 VIBE 1                         |
| 149 | DX7      | DX7 MARIMBA                        |
| 150 | DX7      | DX7 KOTO                           |
| 151 | DX7      | DX7 FLUTE 1                        |
| 152 | DX7      | DX7 ORCH-CHIME                     |
| 153 | DX7      | DX7 TUB BELLS                      |
| 154 | DX7      | DX7 STEEL DRUM                     |
| 155 | DX7      | DX7 TIMPANI                        |
| 156 | DX7      | DX7 REFS WHISL                     |
| 157 | DX7      | DX7 VOICE 1                        |
| 158 | DX7      | DX7 TRAIN                          |
| 159 | DX7      | DX7 TAKE OFF                       |
| 160 | DX7      | DX7 PIANO 4                        |
| 161 | DX7      | DX7 PIANO 5                        |
| 162 | DX7      | DX7 E.PIANO 2                      |
| 163 | DX7      | DX7 E.PIANO 3                      |
| 164 | DX7      | DX7 E.PIANO 4                      |
| 165 | DX7      | DX7 PIANO 5THS                     |
| 166 | DX7      | DX7 CELESTE                        |
| 167 | DX7      | DX7 TOY PIANO                      |
| 168 | DX7      | DX7 HARPSICH 2                     |
| 169 | DX7      | DX7 HARPSICH 3                     |
| 170 | DX7      | DX7 CLAV 2                         |
| 171 | DX7      | DX7 CLAV 3                         |
| 172 | DX7      | DX7 E.ORGAN 2                      |
| 173 | DX7      | DX7 E.ORGAN 3                      |
| 174 | DX7      | DX7 E.ORGAN 4                      |
| 175 | DX7      | DX7 E.ORGAN 5                      |
| 176 | DX7      | DX7 PIPES 2                        |
| 177 | DX7      | DX7 PIPES 3                        |
| 178 | DX7      | DX7 PIPES 4                        |
| 179 | DX7      | DX7 CALIOPE                        |
| 180 | DX7      | DX7 ACCORDION                      |
| 181 | DX7      | DX7 SITAR                          |
| 182 | DX7      | DX7 GUITAR 3                       |
| 183 | DX7      | DX7 GUITAR 4                       |
| 184 | DX7      | DX7 GUITAR 5                       |
| 185 | DX7      | DX7 GUITAR 6                       |
| 186 | DX7      | DX7 LUTE                           |
| 187 | DX7      | DX7 BANJO                          |
| 188 | DX7      | DX7 HARP 1                         |
| 189 | DX7      | DX7 HARP 2                         |
| 190 | DX7      | DX7 BASS 3                         |
| 191 | DX7      | DX7 BASS 4                         |
| 192 | DX7      | DX7 PICCOLO                        |
| 193 | DX7      | DX7 FLUTE 2                        |
| 194 | DX7      | DX7 OBOE                           |
| 195 | DX7      | DX7 CLARINET                       |
| 196 | DX7      | DX7 SAX BC                         |
| 197 | DX7      | DX7 BASSOON                        |
| 198 | DX7      | DX7 STRINGS 4                      |
| 199 | DX7      | DX7 STRINGS 5                      |
| 200 | DX7      | DX7 STRINGS 6                      |
| 201 | DX7      | DX7 STRINGS 7                      |
| 202 | DX7      | DX7 STRINGS 8                      |
| 203 | DX7      | DX7 BRASS 4                        |
| 204 | DX7      | DX7 BRASS 5                        |
| 205 | DX7      | DX7 BRASS 6 BC                     |
| 206 | DX7      | DX7 BRASS 7                        |
| 207 | DX7      | DX7 BRASS 8                        |
| 208 | DX7      | DX7 RECORDER                       |
| 209 | DX7      | DX7 HARMONICA1                     |
| 210 | DX7      | DX7 HRMNCA2 BC                     |
| 211 | DX7      | DX7 VOICE 2                        |
| 212 | DX7      | DX7 VOICE 3                        |
| 213 | DX7      | DX7 GLOKENSPL                      |
| 214 | DX7      | DX7 VIBE 2                         |
| 215 | DX7      | DX7 XYLOPHONE                      |
| 216 | DX7      | DX7 CHIMES                         |
| 217 | DX7      | DX7 GONG 1                         |
| 218 | DX7      | DX7 GONG 2                         |
| 219 | DX7      | DX7 BELLS                          |
| 220 | DX7      | DX7 COW BELL                       |
| 221 | DX7      | DX7 BLOCK                          |
| 222 | DX7      | DX7 FLEXATONE                      |
| 223 | DX7      | DX7 LOG DRUM                       |
| 224 | DX7      | DX7 SYN-LEAD 2                     |
| 225 | DX7      | DX7 SYN-LEAD 3                     |
| 226 | DX7      | DX7 SYN-LEAD 4                     |
| 227 | DX7      | DX7 SYN-LEAD 5                     |
| 228 | DX7      | DX7 SYN-CLAV 1                     |
| 229 | DX7      | DX7 SYN-CLAV 2                     |
| 230 | DX7      | DX7 SYN-CLAV 3                     |
| 231 | DX7      | DX7 SYN-PIANO                      |
| 232 | DX7      | DX7 SYNBRASS 1                     |
| 233 | DX7      | DX7 SYNBRASS 2                     |
| 234 | DX7      | DX7 SYNORGAN 1                     |
| 235 | DX7      | DX7 SYNORGAN 2                     |
| 236 | DX7      | DX7 SYN-VOX                        |
| 237 | DX7      | DX7 SYN-ORCH                       |
| 238 | DX7      | DX7 SYN-BASS 1                     |
| 239 | DX7      | DX7 SYN-BASS 2                     |
| 240 | DX7      | DX7 HARP-FLUTE                     |
| 241 | DX7      | DX7 BELL-FLUTE                     |
| 242 | DX7      | DX7 E.P-BRS BC                     |
| 243 | DX7      | DX7 T.BL-EXPA                      |
| 244 | DX7      | DX7 CHIME-STRG                     |
| 245 | DX7      | DX7 B.DRM-SNAR                     |
| 246 | DX7      | DX7 SHIMMER                        |
| 247 | DX7      | DX7 EVOLUTION                      |
| 248 | DX7      | DX7 WATER GDN                      |
| 249 | DX7      | DX7 WASP STING                     |
| 250 | DX7      | DX7 LASER GUN                      |
| 251 | DX7      | DX7 DESCENT                        |
| 252 | DX7      | DX7 OCTAVE WAR                     |
| 253 | DX7      | DX7 GRAND PRIX                     |
| 254 | DX7      | DX7 ST.HELENS                      |
| 255 | DX7      | DX7 EXPLOSION                      |
| 256 | Piano    | dpwe piano                         |
| 257 | AMYboard | amyboard default                   |
