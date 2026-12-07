# 04 — Board C sound engine (AMY bridge)

Source repo: `md7_sound_engine_amy` (Board C, ESP32-S3, octal PSRAM). Paths below are relative to
that repo unless they start with `md7_protocol/`. Line numbers are from the snapshot read for this
document.

Key files:

| File                                             | Role                                                                                     |
| ------------------------------------------------ | ---------------------------------------------------------------------------------------- |
| `main/comm/uart_slave_c.c`                       | UART2 receiver, command switch (`handle_command`, line 620), all C→A replies             |
| `main/amy_bridge.cpp` / `.h`                     | Turns commands into `amy_event`s: patches, filter, ADSR, samplers, sequencer, looper, DJ |
| `main/es8388_bridge.cpp`, `main/es8388_driver.c` | Codec volume, speaker/headphone/dual-out gating                                          |
| `main/usb_audio_host.c`                          | USB Audio Class host (USB speaker/headset + mic)                                         |
| `main/mic_recorder.c`                            | Mic take recorder to SD                                                                  |
| `main/sd_card_bridge.cpp`, `main/load_info.c`    | SD card, WAV banks, slot manifest (see doc 06)                                           |
| `main/amy/`                                      | Vendored AMY engine (locally patched: 48 kHz, file-streamed PCM, reverse play, trim)     |

External MIDI on Board C is output-only at `a169f97` (see doc 02, and
[`../upstream/firmware-progress.md`](../upstream/firmware-progress.md) for the MIDI input in
review). This document does not repeat that.

---

## 1. Engine configuration

`amy_bridge_init()` (`main/amy_bridge.cpp:577`):

| Setting          | Value                                                                        | Line             |
| ---------------- | ---------------------------------------------------------------------------- | ---------------- |
| Audio out        | `AMY_AUDIO_IS_NONE`. AMY renders into a buffer; the bridge writes I2S itself | 582              |
| MIDI             | `AMY_MIDI_IS_UART`, `midi_in = -1` (no RX pin)                               | 585–586          |
| `max_voices`     | 32                                                                           | 589              |
| `max_oscs`       | 120                                                                          | 590              |
| FX               | chorus = 1, reverb = 1, echo = 1                                             | 593–595          |
| `default_synths` | 1 (AMY boot synths, see §3)                                                  | 596              |
| `startup_bleep`  | 1                                                                            | 597              |
| Cores            | multicore + multithread                                                      | 600–601          |
| Sample rate      | `AMY_SAMPLE_RATE = 48000` on ESP (patched in `main/amy/amy.h:78-85`)         |                  |
| Block size       | `AMY_BLOCK_SIZE = 256` frames (5.33 ms)                                      | `amy.h:76`       |
| Buses            | `AMY_NUM_BUSES = 4` (each bus has its own EQ/chorus/reverb/echo)             | `amy.h:109-110`  |
| Sequencer        | `sequencer_init(256)` (256 tags), PPQ 48                                     | 637, `amy.h:190` |
| Beat hook        | `amy_external_sequencer_hook = amy_bridge_beat_hook`                         | 641              |
| Bus 0 volume     | `volume[0] = 7.0` (`AMY_BUS_FULL_SCALE`, "-3 dB under AMY's 10.0")           | 563, 623–629     |
| Drum bend        | synth 10 `freq_coefs[COEF_BEND] = 0` so octave/bend never transposes drums   | 608–613          |

Output gain chain (`amy_bridge.cpp:1040-1072`): AMY bus mixer (0.1 × 7.0) → AMY soft limiter →
AMY's ESP `>>1` → bridge doubles every sample with saturation (recovers 6 dB) → ES8388 DAC
digital (always 0 dB unless muted) → analogue OUT1/OUT2 volume (§10).

## 2. Value scaling cheat sheet

All MD-7 wire values are bytes. AMY uses floats.

| Quantity         | Wire        | AMY                            | Formula                                                                   | Source                |
| ---------------- | ----------- | ------------------------------ | ------------------------------------------------------------------------- | --------------------- |
| Velocity         | 0..127      | `velocity` 0..1                | `v / 127`                                                                 | `amy_bridge.cpp:2048` |
| Master volume    | 0..127      | bus `volume[b]`                | `7.0 × v/127 × track_frac`                                                | 2205–2221, 1530–1535  |
| Filter cutoff    | 0..127      | `filter_freq_coefs[CONST]` Hz  | `65 × 2^(v × 7.53/127)` → 65 Hz .. ~12.0 kHz                              | 908–912               |
| Resonance        | 0..127      | `resonance` (Q)                | `0.7 × 2^(v/32)` → 0.70 .. ~10.9                                          | 949–951               |
| Filter env depth | 0..127      | `filter_freq_coefs[COEF_EG0]`  | `v × 5/127` (0..5 octaves)                                                | 945–947               |
| Key tracking     | 0..127      | `filter_freq_coefs[COEF_NOTE]` | `v / 127` (1.0 = full)                                                    | 941–943               |
| Filter LFO depth | 0..127      | cutoff swept by bridge         | `cutoff × 2^((v×2/127) × sin(2π·5.5Hz·t))`, ±2 oct at 127, 200 Hz updates | 971–991               |
| Filter type      | 0..3        | `filter_type`                  | 0→LPF(1), 1→LPF24(4), 2→BPF(2), 3→HPF(3); value `& 3`                     | 904–906, 997–1003     |
| Attack           | 0..127      | `eg0_times[0]` ms              | `v × 2000/127` (0..2000 ms), level 1.0                                    | 2051–2052             |
| Decay            | 0..127      | `eg0_times[1]` ms              | `v × 3000/127` (0..3000 ms)                                               | 2053                  |
| Sustain          | 0..127      | `eg0_values[1]`                | `v / 127`                                                                 | 2054                  |
| Release          | 0..127      | `eg0_times[2]` ms              | `v × 3000/127` (0..3000 ms), level 0                                      | 2055–2056             |
| Vibrato depth    | 0..127      | global `pitch_bend`            | `base + (v/127 × 0.5) × sin(2π·5.5Hz·t)`, 4 ms tick                       | 1145–1162             |
| Octave           | int8        | global `pitch_bend`            | `oct × 12`                                                                | 2231–2243             |
| Pitch bend       | 14-bit      | global `pitch_bend`            | `(raw − 8192) / 4096` (meant as ±2 semitones)                             | 2245–2256             |
| Pan (seq/looper) | 0..127      | `pan_coefs[CONST]` 0..1        | `v / 127` (64 ≈ centre)                                                   | 1488, 1747            |
| Track volume     | 0..127      | bus `volume[track]`            | `7.0 × master × v/127 × ¼`                                                | 1518–1535             |
| BPM              | 16-bit      | `tempo`                        | clamp 20..400                                                             | 2546–2554             |
| Slot tune        | semi, cents | PCM `freq_coefs[CONST]`        | `440 × 2^(((base−60) + fine/100)/12)`                                     | 1355–1362, 1849–1857  |
| DJ rate          | ‰ int16     | deck osc `freq_coefs[CONST]`   | `440 ×                                                                    | rate                  | /1000`, clamp 2500 | 2352–2358 |

**Probable unit bug (verify on hardware):** AMY's global `pitch_bend` is in **octaves**, not
semitones. `amy.c:1547` feeds `amy_global.pitch_bend` straight into the log-frequency (octave)
domain, and AMY's own MIDI handler scales a full wheel to ±1/6 octave (`amy_midi.c:137-139`). The
bridge writes semitone numbers (`amy_bridge.cpp:2234-2239`, `2249`, `1147/1160`). Taken literally,
`CMD_SET_OCTAVE +1` bends by 12 octaves, the wheel by ±2 octaves and full vibrato by ±½ octave.
An editor should not depend on these three until this is checked.

---

## 3. Synths, oscillators, buses and presets

### Synth (instrument) numbers in use

| Synth | Purpose                                                                      | Voices × oscs/voice                     | Bus     | Created by                                                |
| ----- | ---------------------------------------------------------------------------- | --------------------------------------- | ------- | --------------------------------------------------------- |
| 0     | Melodic: patch 256 (piano) / 257 (amyboard). At boot: AMY sine "bleeper"     | 4 × 25 (piano), 4 × 4 (257); boot 1 × 1 | 0       | `sound_fx_apply` 2118–2126; AMY `api.c:288-295`           |
| 1     | Melodic: Juno-106 patches 0–127 (boot default, patch 0)                      | 4 × 6 (boot: 6 × 6)                     | 0       | 2110–2113; `api.c:317-321`                                |
| 2     | Melodic: DX7 patches 128–255 (boot: patch 128)                               | 4 × 8 (boot: 6 × 8)                     | 0       | 2114–2117; `api.c:309-313`                                |
| 3     | Patch sampler (user patch 1024 = one RAM PCM osc)                            | 8 × 1                                   | 0       | 1832–1834, 1984–1988                                      |
| 4–7   | Sequencer NOTES tracks 0–3                                                   | 3 × (patch)                             | track k | 295–296, 1571–1579                                        |
| 10    | GM drum kit (`_SYNTH_FLAGS_MIDI_DRUMS \| IGNORE_NOTE_OFFS`, amp const 5.0)   | 6 × 1 PCM                               | 0       | AMY `api.c:298-306`, rebuilt by `drums_restore` 2599–2628 |
| 11–13 | Per-track GM drum kits for sequencer tracks 1–3 (track 0 uses synth 10)      | 4 × 1 PCM                               | track   | 1437–1459                                                 |
| 20–26 | Drum looper voices 0–6, one 1-voice PCM synth each (`IGNORE_NOTE_OFFS` only) | 1 × 1                                   | 0       | 282–283, 1713–1736                                        |
| 30    | Factory tone test (sine)                                                     | 1 × 1                                   | 0       | 731, 758–789                                              |

Osc counts per patch come from `patch_oscs[]` in `main/amy/patches.h:272`: 6 for 0–127, 8 for
128–255, 25 for 256, 4 for 257. (The comment at `amy_bridge.cpp:228` saying "5 oscs/voice" is
stale.)

### Fixed oscillators (outside the voice allocator)

| Osc      | Use                                                                   | Source                                |
| -------- | --------------------------------------------------------------------- | ------------------------------------- |
| 110, 111 | DJ deck 0, 1 (`PCM_MIX`, file preset 240/241, `COEF_BEND` 0, pan 0.5) | 253–254, 517–526                      |
| 112–115  | Streamed sampler voices 0–3 (keyboard kit + sequencer SAMPLER tracks) | 260–261                               |
| 120–123  | AMY chorus mod sources (`AMY_OSCS + bus`)                             | `amy.h:169`, `amy_bridge.cpp:256-259` |

These fixed indices sit inside the 120-osc pool, so they share space with allocator voices.

### Osc budget

120 oscs and 32 voices total. The boot default synths take 1 + 36 + 48 + 6 = 91 oscs. On the first
`CMD_SET_SOUND_FX`, every melodic synth (0/1/2) other than the target is released
(`num_voices = 0`, `amy_bridge.cpp:2128-2138`) so 4 × 25 piano oscs plus the drums fit.
Sequencer NOTES tracks use 3 voices each "so four Juno/DX7 tracks fit the 120-osc budget"
(`amy_bridge.cpp:292-295`).

### Buses

- Bus 0 carries everything outside the sequencer, plus sequencer track 0.
- While a sequencer track is set up (`s_seq_trk_owned`), bus k = track k. Each owned bus gets
  ¼ of full scale (`SEQ_TRK_BUS_SHARE`, 1518) so four tracks sum to one page's level.
- `seq_track_buses_release()` (1549) puts all four buses back at 7.0 × master when another page
  takes over (`CMD_SET_SOUND_FX`, `CMD_SAMPLER_MODE` on).

### PCM preset numbers

| Preset          | Type                      | Use                                                                                                                                              |
| --------------- | ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| ROM 0..N        | AMY built-in drum samples | GM drum map via `setup_drum_event()` (`patches.c`)                                                                                               |
| 240–255         | FILE (streamed from SD)   | WAV banks 0–15 (`SD_WAV_PRESET_BASE`, `sd_card_bridge.h:25-31`). Convention: banks 0/1 = DJ decks, 2..14 = kit keys (key k → bank 2+k), 15 spare |
| 260, 261        | MEMORY (PSRAM)            | Patch sampler, used alternately (`amy_bridge.cpp:1838`)                                                                                          |
| user patch 1024 | patch                     | Patch sampler wrapper (`_PATCHES_FIRST_USER_PATCH`, `patches.c:9`)                                                                               |

---

## 4. Patch bank (`CMD_SET_SOUND_FX` 0x3C)

`NUM_PATCHES = 258` (`md7_protocol.h:218`). Payload is `fx_lo, fx_hi` (LE), handled in
`uart_slave_c.c:679-685` → `amy_bridge_set_sound_fx()` → `sound_fx_apply()`
(`amy_bridge.cpp:2094-2149`).

| ID      | Bank                                                                                                                             | Synth | Voices |
| ------- | -------------------------------------------------------------------------------------------------------------------------------- | ----- | ------ |
| 0–127   | Juno-106 (AMY `patches.h` strings, e.g. 0 = "Juno A11 Brass Set 1")                                                              | 1     | 4      |
| 128–255 | DX7 (e.g. 128 = "DX7 BRASS 1")                                                                                                   | 2     | 4      |
| 256     | dpwe piano (`INTERP_PARTIALS`, locally trimmed to amp 0.25, `patches.h:262-269`)                                                 | 0     | 4      |
| 257     | amyboard default                                                                                                                 | 0     | 4      |
| ≥ 258   | **clamped to 0** (`amy_bridge.cpp:2102`). User WAV slots 258..359 cannot be selected this way; Board A uses `CMD_SLOT_PATCH_ARM` |       |        |

Sequence for a patch change:

1. Release the four sequencer buses (`seq_track_buses_release`).
2. Remember `s_last_fx` (used to rebuild on ALL_NOTES_OFF).
3. Release the other melodic synths (`num_voices = 0`).
4. Send `{synth, patch_number, num_voices}`.

Patches are ROM strings. There is no user-patch storage, no patch dump/edit command and no
per-patch parameter readback. The filter/ADSR/vibrato values of §5 are **sticky overrides**
applied on top of whichever patch is loaded, and they are re-sent after every note-on
(`amy_bridge.cpp:2061-2064`) so voice re-allocation cannot lose them.

The `sound_fx_t` enum (0–24, `md7_protocol.h:352-394`) is a leftover from the ML_SynthTools
engine. Board C ignores it and reads the ID as an AMY patch number.

### Effects actually in play

- **Reverb and echo** are enabled but **never set by MD-7 code**. A grep of `main/` finds no
  reverb/echo writes, and the defaults are `REVERB_DEFAULT_LEVEL 0` and `ECHO_DEFAULT_LEVEL 0`
  (`amy.h:177,183`). They are effectively off. No AMY patch string touches `h` or `M` either.
- **Chorus and EQ** are set by the Juno patch strings themselves. Of the 128 Juno patches,
  65 end with `k0` (chorus off), 40 with `k1,,0.5,0.5` and 23 with `k1,,0.83,0.5`
  (level 1, LFO 0.5/0.83 Hz, depth 0.5). EQ is one of `x0,0,0`, `x7,-3,-3`, `x-8,0,0` or `x-15,8,8`
  (dB). Patch 256 sets `k0`. AMY chorus defaults: LFO 0.5 Hz, depth 0.5, level 0, max delay 320
  (`amy.h:164-167`).
- **DJ EQ tilt** (`CMD_DJ_MIX` param 2) writes bus-0 EQ, which affects every bus-0 sound
  (§9).
- `PARAM_FX_TYPE/MIX/TIME/FEEDBACK/RATE` (0x01–0x05) are **ignored** (§5). An editor that wants
  reverb/chorus/echo control needs firmware support. AMY already accepts the parameters (§12).

AMY effect parameter ranges, if firmware ever exposes them (per bus, `amy.h:164-187`):

| FX         | Fields                                               | Defaults              |
| ---------- | ---------------------------------------------------- | --------------------- |
| Reverb `h` | level, liveness (0..1), damping (0..1), xover_hz     | 0, 0.85, 0.5, 3000    |
| Chorus `k` | level, max_delay (samples), lfo_freq (Hz), depth     | 0, 320, 0.5, 0.5      |
| Echo `M`   | level, delay_ms, max_delay_ms, feedback, filter_coef | 0, 500, 743.039, 0, 0 |
| EQ `x`     | low, mid, high (dB; centres 800 / 2500 / 7000 Hz)    | 0, 0, 0               |

---

## 5. `CMD_SET_PARAM` (0x33): `param_id(1) + value(1)`

Dispatch: `uart_slave_c.c:645-663`. Every handler stores the value and pushes it to the
**currently active melodic synth** (`s_active_synth`).

| ID     | Name                  | Handled | Effect / maths                                                                                                                                                   | AMY target                                      |
| ------ | --------------------- | ------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------- |
| 0x00   | `PARAM_VOLUME`        | yes     | `s_master_frac = v/127`. Writes all 4 bus volumes: `7.0 × frac × (owned ? track_vol/127 × ¼ : 1)`                                                                | `volume[0..3]` (`amy_bridge.cpp:2205`)          |
| 0x01   | `PARAM_FX_TYPE`       | **no**  | dropped silently                                                                                                                                                 | —                                               |
| 0x02   | `PARAM_FX_MIX`        | **no**  | dropped silently                                                                                                                                                 | —                                               |
| 0x03   | `PARAM_FX_TIME`       | **no**  | dropped silently                                                                                                                                                 | —                                               |
| 0x04   | `PARAM_FX_FEEDBACK`   | **no**  | dropped silently                                                                                                                                                 | —                                               |
| 0x05   | `PARAM_FX_RATE`       | **no**  | dropped silently                                                                                                                                                 | —                                               |
| 0x06   | `PARAM_FILTER_CUTOFF` | yes     | `65·2^(v·7.53/127)` Hz. Not sent while MOD > 0 (the LFO owns the cutoff)                                                                                         | `filter_freq_coefs[CONST]` (993, 937–940)       |
| 0x07   | `PARAM_FILTER_RES`    | yes     | `Q = 0.7·2^(v/32)`                                                                                                                                               | `resonance` (994, 949–951)                      |
| 0x08   | `PARAM_MOTOR0_ASSIGN` | **no**  | Board A-side only                                                                                                                                                | —                                               |
| 0x09   | `PARAM_MOTOR1_ASSIGN` | **no**  | Board A-side only                                                                                                                                                | —                                               |
| 0x0A   | `PARAM_ARP_MODE`      | **no**  | Board A-side only                                                                                                                                                | —                                               |
| 0x0B   | `PARAM_ARP_OCTAVES`   | **no**  | Board A-side only                                                                                                                                                | —                                               |
| 0x0C   | `PARAM_SOUND_C1`      | **no**  | —                                                                                                                                                                | —                                               |
| 0x0D   | `PARAM_SOUND_C2`      | **no**  | —                                                                                                                                                                | —                                               |
| 0x0E   | `PARAM_VIBRATO`       | yes     | 0 = stop the timer and restore the base bend. 1..127 = 4 ms `esp_timer` writes `pitch_bend = base + (v/127)·0.5·sin(2π·5.5·t)`                                   | global `pitch_bend` (1164–1187)                 |
| 0x0F   | `PARAM_ADSR_ATTACK`   | yes     | stores A and sets `s_adsr_active = true`. Used on the **next note-on**: `eg0_times[0] = v·2000/127` ms → 1.0                                                     | `eg0` breakpoints (1189–1201, 2049–2058)        |
| 0x10   | `PARAM_ADSR_DECAY`    | yes     | `eg0_times[1] = v·3000/127` ms                                                                                                                                   | eg0                                             |
| 0x11   | `PARAM_ADSR_SUSTAIN`  | yes     | `eg0_values[1] = v/127`                                                                                                                                          | eg0                                             |
| 0x12   | `PARAM_ADSR_RELEASE`  | yes     | `eg0_times[2] = v·3000/127` ms → 0                                                                                                                               | eg0                                             |
| 0x13   | `PARAM_FILTER_TYPE`   | yes     | `v & 3`: 0 LPF12, 1 LPF24, 2 BPF, 3 HPF                                                                                                                          | `filter_type` (997–1003)                        |
| 0x14   | `PARAM_FILTER_ENV`    | yes     | `v·5/127` octaves                                                                                                                                                | `filter_freq_coefs[COEF_EG0]`                   |
| 0x15   | `PARAM_FILTER_KBD`    | yes     | `v/127`                                                                                                                                                          | `filter_freq_coefs[COEF_NOTE]`                  |
| 0x16   | `PARAM_FILTER_MOD`    | yes     | 0→>0 caches the current cutoff as the sweep centre. >0 runs a 5.5 Hz sine sweep of ±`v·2/127` octaves from `flt_service()` every ≥5 ms. >0→0 restores the centre | `filter_freq_coefs[CONST]` (1004–1020, 971–991) |
| ≥ 0x17 | —                     | no      | dropped                                                                                                                                                          | —                                               |

Notes for an editor:

- Each override starts as `-1` (untouched), meaning "patch owns it" (`amy_bridge.cpp:895-900`).
  Once touched, it stays applied until reboot. **There is no "reset to patch value" command**.
  A patch change does not clear the overrides, so they carry over to the next patch.
- ADSR defaults before any write are A=0, D=0, S=127, R=0, inactive (`amy_bridge.cpp:1142`).
  Once any ADSR param is written, _all four_ are applied to every note on the melodic synth
  (not to the patch sampler, streamed sampler or drums). The ADSR replaces the patch's own eg0
  for each note-on event.
- Filter events go to `synth = s_active_synth` and expand to each voice's base osc. For Juno
  patches that is the silent filter "carrier" osc (`amy_bridge.cpp:882-894`).
- Nothing reads back. Board C keeps no parameter mirror that Board A can query.

---

## 6. Every Board A → C command

Frame: `0xAA | LEN | CMD | DATA… | XOR(LEN,CMD,DATA)`, LEN = 1 + data length, data ≤ 128
(`md7_uart_frame.h:30-33`). UART2 at **460 800 baud** (`main/pin_config_c.h:49-50`; the 115 200 in
the file header comment is stale). In the switch, `len` counts the CMD byte, so `buf[1]` is the
first payload byte. Frames shorter than the stated minimum are dropped silently. Multi-byte fields
are **little-endian** unless marked BE.

| Cmd  | Name              | Payload (min len)                                   | Handler → effect                                                                                                                                                            | Reply                                      |
| ---- | ----------------- | --------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------ |
| 0x30 | NOTE_ON           | note, vel (3)                                       | `amy_bridge_note_on` (2027): MIDI-out mirror, then patch sampler → streamed sampler → active synth (+ADSR, + filter re-send)                                                | —                                          |
| 0x31 | NOTE_OFF          | note, vel (3, vel ignored)                          | `amy_bridge_note_off` (2067)                                                                                                                                                | —                                          |
| 0x33 | SET_PARAM         | id, value (3)                                       | §5                                                                                                                                                                          | —                                          |
| 0x34 | SET_BPM           | **bpm_lo, bpm_hi** (3)                              | `tempo` clamp 20..400 (2546). The header says "hi, lo", but the code reads LE (`uart_slave_c.c:1397`)                                                                       | —                                          |
| 0x36 | SET_OCTAVE        | int8 (2)                                            | global `pitch_bend = oct×12` (see unit note §2)                                                                                                                             | —                                          |
| 0x37 | REQ_STATUS        | —                                                   |                                                                                                                                                                             | 0x37, 5 bytes (§7)                         |
| 0x39 | SET_DRUM_PATTERN  | step, pattern_len, drum_note, vel, tag (6)          | sets beat length, schedules a looping drum event on synth 10: tick = step×step_ticks, period = len×step_ticks (2633). The header's "+ pattern(1)" is wrong                  | —                                          |
| 0x3A | ALL_NOTES_OFF     | —                                                   | stop sampler voices, all-notes-off on synths 0,1,2,3,4–7, then release and re-instantiate the melodic synth (or reload patch 1024) (2151–2203). Also MIDI-out all-notes-off | —                                          |
| 0x3B | SET_MUTE          | flag (2)                                            | stores `s_muted`, but **nothing reads it**: no effect                                                                                                                       | —                                          |
| 0x3C | SET_SOUND_FX      | lo, hi (3)                                          | §4                                                                                                                                                                          | —                                          |
| 0x3D | KEYPRESS_BITS     | mask_lo, mask_hi (3)                                | diffs a 12-bit mask against the previous one. Bit i → note 60+i, vel 100. First frame after a >250 ms gap only re-baselines (`uart_slave_c.c:731-767`)                      | —                                          |
| 0x3F | SET_SPEAKER_VOL   | pct (2)                                             | `es8388_set_speaker_vol` (§10)                                                                                                                                              | —                                          |
| 0x40 | SET_HP_VOL        | pct (2)                                             | `es8388_set_hp_vol`                                                                                                                                                         | —                                          |
| 0x41 | SD_LIST           | [path_len, path] (1)                                | list dir (§ doc 06)                                                                                                                                                         | 0x43 header + entries                      |
| 0x42 | SD_LOAD           | bank, preset_idx, fname_len, fname (4)              | `.wav` → `sd_card_load_wav(fname, bank)`. `.sf2` → stub (fails)                                                                                                             | 0x44                                       |
| 0x45 | SD_LIST_PRESETS   | fname_len, fname (2)                                | SF2 stub: always count 0                                                                                                                                                    | 0x46                                       |
| 0x47 | SET_SUSTAIN       | flag (2)                                            | `pedal` on active synth (2223)                                                                                                                                              | —                                          |
| 0x48 | DRUM_NOTE         | note, vel (3)                                       | `(0,0)` = drums off. Otherwise an immediate one-shot on synth 10 (`sequence[0] = -1`)                                                                                       | —                                          |
| 0x49 | SEQUENCER_RUN     | run (2)                                             | run: `drums_restore` + AMY message `"zY1"`. Stop: `"zY0"` (2556)                                                                                                            | —                                          |
| 0x4A | SEQUENCER_CLEAR   | —                                                   | AMY message `"S4096"` (`RESET_SEQUENCER`) (2566)                                                                                                                            | —                                          |
| 0x4C | DRUMS_ON          | —                                                   | `drums_restore` (rebuild synth 10 if missing, zero bend)                                                                                                                    | —                                          |
| 0x4D | PITCH_BEND        | lo7, hi7 (3)                                        | `(hi<<7 \| lo) − 8192) / 4096` → `pitch_bend`                                                                                                                               | —                                          |
| 0x4E | SET_PATTERN_LEN   | len (2) [+ step_ticks]                              | beat-pulse length 1..64. Optional byte = ticks/step 1..96 (12 = 16th, 48 = beat) (2715–2725)                                                                                | —                                          |
| 0x50 | UART_TEST         | seq(2)+payload (3)                                  |                                                                                                                                                                             | 0x51 echoes payload verbatim               |
| 0x53 | SET_USB_AUDIO     | enabled (2)                                         | NVS `system/usb_audio`, **reboots** if changed (§11)                                                                                                                        | —                                          |
| 0x54 | SET_USB_VOL       | pct (2)                                             | UAC speaker volume 0..100 (not persisted)                                                                                                                                   | —                                          |
| 0x55 | DJ_LOAD           | deck(0/1), fname_len, fname (3)                     | `amy_bridge_dj_load` → file preset 240+deck                                                                                                                                 | **0x44** (SD_LOAD_RESP form, preset_cnt 0) |
| 0x56 | DJ_TRANSPORT      | deck, playing (3)                                   | §9                                                                                                                                                                          | —                                          |
| 0x57 | DJ_MIX            | param, value (3)                                    | §9                                                                                                                                                                          | —                                          |
| 0x58 | DJ_SCRUB          | deck, **delta_cdeg int16 BE** (4)                   | §9                                                                                                                                                                          | —                                          |
| 0x59 | DJ_STATUS         | —                                                   |                                                                                                                                                                             | 0x59, 25 bytes (§7)                        |
| 0x5A | DJ_RATE           | deck, **rate‰ int16 BE** (4)                        | §9                                                                                                                                                                          | —                                          |
| 0x5B | DJ_POS            | deck, **travel_cdeg int32 BE** (6)                  | §9                                                                                                                                                                          | —                                          |
| 0x5C | VU_STREAM         | on (2)                                              | start/stop the VU feed (§8)                                                                                                                                                 | 0x5D stream                                |
| 0x5E | WAVE_STREAM       | on (2)                                              | start/stop the scope feed                                                                                                                                                   | 0x5F stream                                |
| 0x60 | SAMPLER_MODE      | on [, bank, keytrack] (2)                           | §8.1                                                                                                                                                                        | —                                          |
| 0x61 | SAMPLER_KIT       | 13 × {slot_lo, slot_hi, bank} (40)                  | §8.1                                                                                                                                                                        | —                                          |
| 0x63 | SD_UNLOAD         | bank (2)                                            | `pcm_unload_preset(240+bank)`, clears name                                                                                                                                  | —                                          |
| 0x64 | SLOT_INFO         | slot (3)                                            | reads load_info.json record                                                                                                                                                 | 0x65, 26 bytes                             |
| 0x66 | WAVEFORM          | slot, buckets (4)                                   | min/max envelope, buckets clamped 8..240                                                                                                                                    | 0x67 chunks                                |
| 0x68 | TRIM_SET          | slot, start u32, end u32 (11)                       | JSON trim (end 0 = EOF). Refused before restore                                                                                                                             | 0x69                                       |
| 0x6A | SLOT_SET          | slot, fname_len, fname (4)                          | probe header, write JSON record                                                                                                                                             | 0x6B                                       |
| 0x6C | SLOT_LIST_REQ     | —                                                   | silent until load_info is ready                                                                                                                                             | 0x6D × n                                   |
| 0x6E | SLOT_BANK_LOAD    | slot, bank (4)                                      | open the slot's file into bank (<16)                                                                                                                                        | 0x6F                                       |
| 0x70 | KIT_GET           | —                                                   |                                                                                                                                                                             | 0x71, 27 bytes                             |
| 0x72 | KIT_SET           | 13 × slot u16 (27)                                  | sanitised, saved to JSON                                                                                                                                                    | 0x73                                       |
| 0x74 | MIC_REC           | action (2)                                          | 1 start, 0 stop, 2 status, 3 clear, 4 cancel+delete                                                                                                                         | 0x75                                       |
| 0x76 | SET_MIC_VOL       | pct (2)                                             | UAC capture feature-unit volume (default 50, not persisted)                                                                                                                 | —                                          |
| 0x77 | SLOT_PITCH_SET    | slot, semi i8, cents i8 (5)                         | clamp ±24 / ±100. JSON `base_note = 60+semi`, mode kept. Live re-tune if armed                                                                                              | 0x78                                       |
| 0x79 | SLOT_PATCH_ARM    | slot (3)                                            | §8.2, blocks ~0.1–1 s                                                                                                                                                       | 0x7A                                       |
| 0x7B | SEQ_NOTE          | step, len, note, vel, dur, target, tag, tag_off (9) | §8.3                                                                                                                                                                        | —                                          |
| 0x7C | MIDI_CFG          | flags, channel (3)                                  | doc 02. Changing the USB bit reboots                                                                                                                                        | —                                          |
| 0x7D | MIDI_HID          | kind, dx i8, dy i8 (4)                              | doc 02                                                                                                                                                                      | —                                          |
| 0x7E | MIDI_STATUS_REQ   | —                                                   |                                                                                                                                                                             | 0x7F, 10 bytes                             |
| 0x80 | SEQ_TRK_SETUP     | track, type, patch_lo, patch_hi (5)                 | §8.3                                                                                                                                                                        | —                                          |
| 0x81 | SEQ_TRK_KIT       | track, 13 × {kind, val_lo, val_hi, bank} (54)       | §8.3                                                                                                                                                                        | —                                          |
| 0x82 | SEQ_TRK_NOTE      | track, on, note, vel (5)                            | §8.3                                                                                                                                                                        | —                                          |
| 0x83 | SEQ_TRK_PARAM     | track, param, value (4)                             | §8.3                                                                                                                                                                        | —                                          |
| 0x84 | DIAG_CODEC        | —                                                   |                                                                                                                                                                             | 0x84, 9 bytes                              |
| 0x85 | DIAG_TONE         | freq_lo, freq_hi, dur_10ms (4)                      | task, L then R channel                                                                                                                                                      | 0x85, 9 bytes                              |
| 0x86 | DIAG_SD           | [size in 4 KB units] (1)                            | default 256 KB                                                                                                                                                              | 0x86, 11 bytes                             |
| 0x87 | LOOPER_VOICE_NOTE | voice, drum_note, vel (4)                           | §8.4                                                                                                                                                                        | —                                          |
| 0x88 | LOOPER_VOICE_FX   | voice, pan, pitch+24 (4)                            | §8.4                                                                                                                                                                        | —                                          |
| 0x89 | SET_DUAL_OUT      | enabled (2)                                         | NVS `system/dual_out` (§10)                                                                                                                                                 | —                                          |
| 0x8A | SD_MAKE_TEST      | —                                                   | creates `/testdir`, `/testdir/empty`, `root_tone.wav`, `testdir/sub_tone.wav`                                                                                               | —                                          |
| 0xFF | PING              | —                                                   | records the time                                                                                                                                                            | 0xFE PONG, 34 bytes                        |

**Defined in `md7_protocol.h` as A→C but not handled** (they fall to `default:` and are logged
"unknown", `uart_slave_c.c:1594`): `CMD_SELECT_PRESET` 0x32, `CMD_PLAY_CHORD` 0x35,
`CMD_LOOPER_CTL` 0x38, `CMD_MIDI_CC` 0x62. 0x62 has no case even though `midi_out_cc()`
exists (`midi_out.c:206`).

---

## 7. Board C → A responses: exact layouts

All multi-byte fields are LE unless marked BE.

| Cmd                       | Bytes            | Layout                                                                                                                                                                                                                                                                                                                                                                                                                            |
| ------------------------- | ---------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 0x37 REQ_STATUS           | 5                | `[0]` cpu=0, `[1]` underrun=0, `[2]` usb_status, `[3..4]` usb_err u16 (`uart_slave_c.c:142-154`). The header's "7 bytes" is wrong                                                                                                                                                                                                                                                                                                 |
| 0xFE PONG                 | 34               | `[0]` 0, `[1]` 0, `[2]` usb_status, `[3..4]` usb_err, `[5]` dj_playing_mask, `[6..9]` deck0 cur_frame u32, `[10..13]` deck0 total u32, `[14..17]` deck1 cur, `[18..21]` deck1 total, `[22]` mic_streaming, `[23]` mic_level 0..100, `[24]` headset HID status, `[25]` HID report count, `[26]` HID last mask, `[27]` USB volume, `[28]` mic_status, `[29..30]` mic_err, `[31]` mic_prev_status, `[32..33]` mic_prev_err (157–202) |
| 0x59 DJ_STATUS            | 25               | `[0]` playing mask (bit d set if deck d plays and its osc is audible), `[1+8d..4+8d]` cur u32, `[5+8d..8+8d]` total u32, `[17+4d..20+4d]` sample_rate u32 (204–228)                                                                                                                                                                                                                                                               |
| 0x7F MIDI_STATUS          | 10               | ble_en, usb_en, ble_adv, ble_conn, usb_mounted, channel, notes_sent u16, ble_stage, ble_error (230–247). The header lists 8                                                                                                                                                                                                                                                                                                       |
| 0x4B BEAT_PULSE           | 2                | step, total_steps (from `beat_report_task`, `main.cpp:135-145`)                                                                                                                                                                                                                                                                                                                                                                   |
| 0x52 HP_STATUS            | 1                | 1 = headphones plugged. Sent on change and every 1 s (`main.cpp:117-131`)                                                                                                                                                                                                                                                                                                                                                         |
| 0x8B USB_HEADSET_REPORT   | n+2              | len, report[len ≤ 64], usb_volume (263–276)                                                                                                                                                                                                                                                                                                                                                                                       |
| 0x5D VU_LEVEL             | 1                | 0..100 (§8.5)                                                                                                                                                                                                                                                                                                                                                                                                                     |
| 0x5F WAVE_DATA            | 128              | int8 samples                                                                                                                                                                                                                                                                                                                                                                                                                      |
| 0x43 SD_LIST_RESP         | 1, then 2+n each | header frame `[count]`, then one frame per entry `[flags][name_len][name]`. flags: 0x01 wav, 0x02 sf2, 0x04 dir                                                                                                                                                                                                                                                                                                                   |
| 0x44 SD_LOAD_RESP         | 4+n              | bank, result (0 ok / 1 fail), preset_cnt (always 0), name_len, name (the bank's current file name, ≤ 120)                                                                                                                                                                                                                                                                                                                         |
| 0x46 SD_LIST_PRESETS_RESP | 1                | total = 0 (SF2 stub)                                                                                                                                                                                                                                                                                                                                                                                                              |
| 0x65 SLOT_INFO_RESP       | **26**           | slot u16, ok, rate u32, ch, frames u32, dur_ms u32, trim_start u32, trim_end u32, **semi i8 (base−60), cents i8** (1097–1152). The header says 24                                                                                                                                                                                                                                                                                 |
| 0x67 WAVEFORM_RESP        | 3+2n             | seq, total, n (≤ 48), n × (min i8, max i8). Failure is a single `0,0,0` frame                                                                                                                                                                                                                                                                                                                                                     |
| 0x69 TRIM_SET_RESP        | 3                | slot u16, ok                                                                                                                                                                                                                                                                                                                                                                                                                      |
| 0x6B SLOT_SET_RESP        | 3                | slot u16, ok                                                                                                                                                                                                                                                                                                                                                                                                                      |
| 0x6D SLOT_LIST_RESP       | 5+n              | total, idx, slot u16, name_len (≤ 20, truncated), name. Empty set = `0,0,FF,FF,0`                                                                                                                                                                                                                                                                                                                                                 |
| 0x6F SLOT_BANK_LOAD_RESP  | 4                | slot u16, bank, ok                                                                                                                                                                                                                                                                                                                                                                                                                |
| 0x71 KIT_GET_RESP         | 27               | ok (0 = load_info not restored yet), 13 × slot u16 (0xFFFF = none)                                                                                                                                                                                                                                                                                                                                                                |
| 0x73 KIT_SET_RESP         | 1                | ok                                                                                                                                                                                                                                                                                                                                                                                                                                |
| 0x75 MIC_RESP             | 6+n              | state, level, peak, secs u16, name_len (≤ 31), name. States: 0 idle, 1 rec, 2 no-mic, 3 saved, 4 error, 5 saving (`mic_recorder.h:31-36`)                                                                                                                                                                                                                                                                                         |
| 0x78 SLOT_PITCH_SET_RESP  | 3                | slot u16, ok                                                                                                                                                                                                                                                                                                                                                                                                                      |
| 0x7A SLOT_PATCH_ARM_RESP  | 3                | slot u16, ok                                                                                                                                                                                                                                                                                                                                                                                                                      |
| 0x84 DIAG_CODEC           | 9                | ok, then {reg, val} for regs 0x00, 0x01, 0x04, 0x2E (1533–1556)                                                                                                                                                                                                                                                                                                                                                                   |
| 0x85 DIAG_TONE            | **9**            | ok (L and R peaks both > 200), peak u16 **BE**, usb_streaming, attempts, peakL u16 BE, peakR u16 BE (442–451). The header lists 4                                                                                                                                                                                                                                                                                                 |
| 0x86 DIAG_SD              | 11               | mounted, ok bits (1 = write, 2 = read), wr_kbps u16 **BE**, rd_kbps BE, size_kb BE, verified, free_mb BE (601–609)                                                                                                                                                                                                                                                                                                                |
| 0x51 UART_TEST_ACK        | n                | payload echo                                                                                                                                                                                                                                                                                                                                                                                                                      |

USB status codes (`usb_audio_host.c:48-58`): 0 disabled, 1 waiting, 2 streaming, 3 unsupported,
4 init error, 5 open error, 6 start error, 7 transfer error, 8 write error. Error = `esp_err_t`
truncated to 16 bits. `0xBEEF` marks a successful re-open after a stale handle.

---

## 8. Sampler, sequencer, looper, streams

### 8.1 Streamed sampler (`CMD_SAMPLER_MODE` / `CMD_SAMPLER_KIT`)

- `SAMPLER_MODE on, bank, keytrack` (`amy_bridge.cpp:1224`): turns the patch sampler off, releases
  the sequencer buses, picks bank (`0xFF` = last loaded, ≥ 16 → 0). `keytrack = 1` means each key
  transposes from C4 (`2^((note−60)/12)`), as freeplay does. 0 means original pitch, as the kit does.
  `on = 0` stops all four voices.
- `SAMPLER_KIT`: 13 keys (notes 60..72) → `{slot, bank}`. bank 0xFF = use the mode bank.
  slot 0xFFFF = no trim/tune lookup.
- Playback (`sampler_play_wav`, 1307–1417): four fixed oscs 112–115. Voice choice: reuse the same
  tag, else a free voice (status not AUDIBLE and not triggered within 100 ms), else round-robin
  steal. On note-on: look up the slot's trim/pitch in load_info, `pcm_set_file_trim(end)`, seek to
  `trim_start`, reset the osc, then `{wave PCM_MIX, preset 240+bank, vel, amp 1, freq_const
440×tune, bend 0, pan}`. A bus is routed in a separate event after the trigger.
- Note-off (legacy kit voices only) does a hard `reset_osc`. There is no envelope or release.
- Limitation: a FILE preset has **one read cursor**, so two voices on the same bank fight
  (`doc/wav_as_patch_study.md` §2).

### 8.2 Patch sampler, WAV-as-patch (`CMD_SLOT_PATCH_ARM`)

`amy_bridge_sample_patch_arm` (1882–2005):

1. Needs load_info ready and a slot file record. Opens `/sdcard/<file>` via AMY file hooks and
   parses it with `wave_parse_header` (PCM 16-bit, 1–2 ch).
2. Applies trim once: `[trim_start, trim_end or EOF)`. Refuses if the length is 0 or
   > **524 288 frames** (`PATCH_SAMPLER_MAX_FRAMES`, ≈10.9 s at 48 kHz, ≈11.9 s at 44.1 kHz).
3. Disarms the previous one. Loads into RAM preset 260 or 261 (alternating) with
   `pcm_load(preset, frames, rate, ch, midinote 60)`, which uses PSRAM.
4. Resets user patch 1024 and defines osc 0 as `PCM_MIX, preset, freq_coefs {CONST 440×tune,
NOTE 1, BEND 0}`.
5. Loads patch 1024 on synth 3 with 8 voices. Stops the streamed sampler.

While armed, every `NOTE_ON/OFF` goes to synth 3 (fully polyphonic, AMY voice stealing).
`CMD_SLOT_PITCH_SET` on the armed slot re-tunes the stored patch and the live voices
(`amy_bridge_sample_patch_update_tune`, 2007). `CMD_SAMPLER_MODE` (any value) disarms it.

### 8.3 Sequencer

AMY's internal sequencer runs at PPQ 48. `s_step_ticks` defaults to 12 (1/16 note).
`CMD_SET_PATTERN_LEN` byte 2 can change it to 1..96.

- `CMD_SET_DRUM_PATTERN` / `CMD_SEQ_NOTE` schedule looping events:
  `sequence = {tick = step×step_ticks, period = len×step_ticks, tag}`. `SEQ_NOTE` target
  0 → synth 10, 2 → synth 3, 1 → synth 3 if the patch sampler is armed, else the active melodic
  synth. If `dur_steps > 0`, a note-off is scheduled at `((step+dur) % len)×step_ticks` with
  **`tag_off`**. AMY replaces all events that share a tag, so `tag_off ≠ tag` is required
  (2654–2704). 256 tags in total.
- Run/stop/clear use AMY wire strings `zY1`/`zY0`/`S4096` (2556–2574).
- Beat pulse: the AMY hook fires each tick. On a step boundary it latches
  `step = (tick/step_ticks) % pattern_len` (default 8). `beat_report_task` sends `CMD_BEAT_PULSE`
  (polled every 1 ms).

**4-track sequencer (`CMD_SEQ_TRK_*`)**, `SEQ_TRK_COUNT = 4`, 13 keys:

| Command                                      | Behaviour                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| -------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `SETUP track, type, patch`                   | `NOTES` (0): patch (≥ 258 → 0) loaded on synth 4+track, 3 voices, `bus = track`, bus gain = 7·master·vol/127·¼, then sticky filter/pan/bend-0. `SAMPLER` (1): all-notes-off and release synth 4+track. `OFF` (0xFF): as SAMPLER, plus bus back to calibration, sampler oscs back to bus 0, per-track drum synth released (1563–1620)                                                                                                                                                     |
| `KIT track, 13×{kind, val_lo, val_hi, bank}` | kind 0 none, 1 WAV (val = slot 258..359, bank < 16 else none), 2 DRUM (val = GM note ≤ 127) (1622–1649)                                                                                                                                                                                                                                                                                                                                                                                  |
| `NOTE track, on, note, vel`                  | SAMPLER: key = note−60 (0..12). WAV → streamed sampler on the track bus (tagged), DRUM → synth 10 (track 0) or 10+track (one-shot). NOTES: synth 4+track, optional per-track ADSR as in §2, plus a "bend guard" timer that zeroes `COEF_BEND` on fresh voice oscs (297–404, 1651–1697)                                                                                                                                                                                                   |
| `PARAM track, param, value`                  | 0 ATK (`eg0_times[0] = v·2000/127`), 4 REL (`v·3000/127`). Either one enables the per-track ADSR; D and S stay at the array defaults **0 / 0** (not 127), so the per-track envelope decays to 0 in 0 ms after the attack. Check this before exposing it. 1 LPF / 2 HPF: cutoff `65·2^(v·7.53/127)`, type LPF24 or HPF. 5 PAN `v/127`. 6 VOL: bus gain (applies to SAMPLER tracks too). 3 PITCH is ignored (Board A transposes). All except VOL are ignored on SAMPLER tracks (1775–1821) |

### 8.4 Drum looper voices

`LOOPER_VOICE_NOTE voice(0..6), note, vel`: lazily creates synth 20+voice (1 voice, PCM,
amp 5.0, `IGNORE_NOTE_OFFS`, bend 0). The GM note goes through `setup_drum_event()` to get its PCM
preset. Pitch is `midi_note += semi` (PCM playback rate). Immediate one-shot (1758–1772).
`LOOPER_VOICE_FX voice, pan, pitch+24`: pan `v/127` on that synth, semitones `pitch−24`.
`voice = 0xFF` sets the looper-page flag (`pan != 0`), which makes the shared **track-3** WAV
sampler voices use per-key looper pan/pitch (1738–1756, 1370–1376). Volume is handled on
Board A (velocity).

### 8.5 VU and waveform streams

In the RX task loop (`uart_slave_c.c:1618-1645`), at a fixed 20 ms cadence (**50 Hz**; the header
says 30 Hz):

- **VU** (`0x5D`): `level = round(100 × sqrt(peak / 5120))`, capped at 100. `peak` = max |sample|
  over both channels since the last read, after the ×2 gain stage.
- **Waveform** (`0x5F`): 128 int8 points = high byte of the left channel, decimated ×8
  (128 × 8 = 1024 samples ≈ 21 ms) from a 2048-sample ring. Start is aligned to a rising edge
  through +800 when one exists, else free-run (`amy_bridge.cpp:853-880`).

Board A re-sends `VU_STREAM` every 5 s. Neither stream stops by itself; A must send 0.

### 8.6 Diagnostics

- `DIAG_TONE`: freq clamped 40..12000 Hz, duration ≥ 50 ms. Uses synth 30 (sine, 1 voice,
  vel 0.6). Forces local I2S even if USB audio streams. Sets speaker and HP to 80 % temporarily.
  Plays L-only (R DAC muted with 0xC0), then R-only, up to two attempts. Pass = both peaks > 200
  (`uart_slave_c.c:391-459`).
- `DIAG_SD`: writes `/sdcard/diag_sd.tmp` in 16 KB chunks (pattern `i·31 + (i>>8) + 0x5A`), keeps the
  best of ≤ 3 write passes (stops at ≥ 400 KB/s), reads back and verifies, deletes. Retries the
  mount if no card is mounted (461–616).
- `DIAG_CODEC`: register readback, expected `0x00=0x35, 0x01=0x40, 0x04=0x3C`.

---

## 9. DJ deck engine

Two decks, each a FILE preset (240 + deck) played on fixed osc 110 + deck.

| Command                | Behaviour (`amy_bridge.cpp`)                                                                                                                                               |
| ---------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `DJ_LOAD deck, name`   | reset osc, wait 2 blocks, `sd_card_load_dj_wav` (any relative `.wav` path), configure osc. Reply is `CMD_SD_LOAD_RESP` (2258)                                              |
| `DJ_TRANSPORT deck, 1` | rewind if at EOF, set anchor pending, reset, trigger `vel 1.0` at `sysclock+1`. `0` → reset osc (stop) (2275)                                                              |
| `DJ_MIX 0, v`          | crossfader 0..100 (default 50): equal-power, deck 0 `cos(v/100·π/2)`, deck 1 `sin(…)` × master                                                                             |
| `DJ_MIX 1, v`          | master 0..100 (default 80) → `amp_coefs[CONST]` per deck                                                                                                                   |
| `DJ_MIX 2, v`          | EQ tilt on **bus 0**: `tilt = (v−50)·0.18` dB, `eq_l = −tilt, eq_m = 0, eq_h = +tilt` (±9 dB) (2313–2333)                                                                  |
| `DJ_SCRUB deck, Δcdeg` | seek `Δcdeg × sample_rate / 20000` frames (20 000 cdeg of platter = 1 s audio) (2335)                                                                                      |
| `DJ_RATE deck, ‰`      | 1000 = 33⅓ RPM native. Sign = direction (`pcm_set_file_direction`),                                                                                                        | rate | clamp 2500 → `freq_const = 440·rate/1000`. 0 = park (stop, keep position). Retriggers if parked or silent, at most every 200 ms (2369–2419) |
| `DJ_POS deck, Δcdeg`   | position servo: expected = anchor + cdeg·sr/20000. Forward only, and not while at the rate clamp. Seeks if the error is > sr/33 (~30 ms), at most every 200 ms (2427–2509) |

Values are not persisted. `[DJDBG]` console logging is on (temporary).

---

## 10. Audio I/O: ES8388 codec and outputs

- I2S master, Philips, 16-bit stereo, **48 kHz**, MCLK 256·fs = 12.288 MHz. DMA 10 × 256 frames
  (`amy_bridge.cpp:645-670`, 550). Pins: MCLK 14, BCLK 11, LRCK 12, DOUT 10, DIN 13 (unused).
  Codec I²C SDA 21 / SCL 47 (`pin_config_c.h`).
- Codec init (`amy_bridge.cpp:74-208`): slave mode, 16-bit I2S, DAC → mixer → OUT1 (headphone)
  and OUT2 (NS4150C class-D → 8 Ω / 1 W speaker). **OUT2 hard ceiling 0x13 (−11 dB)**. Do not raise
  it (speaker damage, see comment block at 125–156).
- Volume (`es8388_bridge.cpp`): the DAC digital volume stays at 0 dB (0xC0 only when muted).
  Attenuation is analogue:
  - Speaker %: `OUT2 = 0x13 − round((100−pct)² × 19 / 10000)`, so 100 % = 0x13, 80 % = 0x12,
    50 % = 0x0E, 0 % = 0x00 (84–99).
  - Headphone %: `OUT1 = round(pct × 0x21 / 100)`, 0x00..0x21 (106–110).
  - Whichever path is active uses its own percentage, and pct 0 mutes. Defaults are speaker 80,
    HP 60. These are **not persisted on C** (Board A pushes them).
- Headphone detect: GPIO2 analogue, < 3000 mV = plugged, polled every 100 ms. The amp enable
  (GPIO42) is on when `dual_out || !headphones` (`es8388_bridge.cpp:120-132`, `main.cpp:55-133`).
- **Dual out** (`CMD_SET_DUAL_OUT`): with headphones in, the speaker stays on as well. Persisted in
  NVS `system/dual_out` because USB-role reboots restart C alone. A Board A push overrides it.
- **USB audio host** (`usb_audio_host.c`): when NVS `system/usb_audio = 1`, the OTG port
  (GPIO19/20) becomes a USB host. It looks for a UAC speaker with 16-bit stereo PCM at 48 kHz
  (else 44.1 kHz with a built-in linear resampler) and a mic with 16-bit **mono 48 kHz**. While the
  speaker streams, AMY output goes **only to USB** and local I2S is disabled
  (`amy_bridge.cpp:1108-1116`), except during the tone test. GPIO45 drives 5 V to the port while
  enabled. Speaker volume (`SET_USB_VOL`) defaults to 100. Mic gain (`SET_MIC_VOL`) defaults to 50
  and goes to the capture feature unit. Headset HID buttons are reported via 0x8B.
- **Mic input path**: every block, up to 256 mono frames are pulled from the mic ring. They are
  fed both into AMY's external input buffer (L = R = mic, usable by `AUDIO_EXT0/1` oscs) and into
  the take recorder (`amy_bridge.cpp:1026-1035`).

## 11. USB role: audio host vs MIDI device (OTG switching)

The ESP32-S3 OTG is one peripheral, so there are two mutually exclusive roles. Each change is
persisted and followed by a reboot:

| Role                                 | NVS                    | Set by                                                                                                                                                | Boot behaviour                                                            |
| ------------------------------------ | ---------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------- |
| USB Audio host (headset/speaker/mic) | `system/usb_audio = 1` | `CMD_SET_USB_AUDIO 1` → `usb_audio_host_set_enabled` saves, toggles GPIO45, `esp_restart()` (`usb_audio_host.c:766-788`)                              | `usb_audio_host_start()` only if `md7_midi/usb == 0` (`main.cpp:185-191`) |
| USB-MIDI + HID device                | `md7_midi/usb = 1`     | `CMD_MIDI_CFG` bit 1 → `midi_out_set_enabled` saves, forces `usb_audio = 0` (which reboots if it was on), else `esp_restart()` (`midi_out.c:107-141`) | `midi_out_init()` starts the TinyUSB device                               |
| Neither                              | both 0                 |                                                                                                                                                       | the serial-JTAG console stays on the port                                 |

BLE-MIDI can be re-aimed live without a reboot. If both BLE and USB are requested, USB wins
(`midi_out.c:41-47`).

## 12. Mic take recorder

`CMD_MIC_REC` → `mic_recorder.c`. Writes `/sdcard/MIC_TAKE_NN.WAV` (NN = highest existing + 1,
`%02d`), 48 kHz / 16-bit / mono, 44-byte header patched about every 2 s and on stop. Maximum
**30 s** (1 440 000 frames), then it auto-stops. 4 s PSRAM ring. Cancel (4) deletes the file. After
save, Board A must send `CMD_SLOT_SET` to bind the take to a slot. File details are in doc 06.

**Bug:** `s_ring` is declared `uint8_t *` (`mic_recorder.c:29`) but holds int16 frames
(`:220`, `:243`). Every sample is truncated to its low byte, so saved takes should contain
garbage/near-silence. The allocation is sized for int16, so this is not memory corruption, just
data loss. Fixed on `main` by [#2](https://github.com/moriarty486/md7_sound_engine_amy/pull/2)
(`s_ring` is `int16_t *`); not released yet.

---

## 13. AMY wire-message protocol (for a SysEx or editor transport)

AMY's native control language is ASCII: a letter, then a value, repeated, with `Z` ending a
message. Example: `v0w1f440l1Z` = osc 0, wave PULSE, freq 440 Hz, velocity 1 (note on).
Parser: `amy_parse_message`, `main/amy/parse.c:637-806`. Lists are comma-separated, and an empty
slot leaves that element unchanged.

MD-7 itself sends only three AMY strings: `zY1`, `zY0` and `S4096`. Everything else goes through
the `amy_event` C API, which carries the same fields.

### Top-level fields

| Letter    | Field             | Value                                                                                                                                                                                                                                                                             |
| --------- | ----------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `a`       | amp coefs         | list of up to 9: const, note, vel, eg0, eg1, mod, bend, ext0, ext1 (`COEF_*`, `amy.h:232-240`)                                                                                                                                                                                    |
| `A`       | eg0 breakpoints   | `t_ms,val,t_ms,val,…` (sets `bp_is_set[0]`)                                                                                                                                                                                                                                       |
| `B`       | eg1 breakpoints   | same                                                                                                                                                                                                                                                                              |
| `b`       | feedback          | float                                                                                                                                                                                                                                                                             |
| `c`       | chained osc       | int                                                                                                                                                                                                                                                                               |
| `d`       | duty coefs        | coef list                                                                                                                                                                                                                                                                         |
| `D`       | debug dump        | int                                                                                                                                                                                                                                                                               |
| `f`       | freq coefs        | coef list. **const in Hz**, `note` 1 = key tracking, `bend` 1 = follow global bend                                                                                                                                                                                                |
| `F`       | filter freq coefs | coef list, const in Hz (AMY floor ≈ 65 Hz)                                                                                                                                                                                                                                        |
| `G`       | filter type       | 0 none, 1 LPF, 2 BPF, 3 HPF, 4 LPF24                                                                                                                                                                                                                                              |
| `h`       | reverb            | level, liveness, damping, xover_hz                                                                                                                                                                                                                                                |
| `H`       | sequence          | tick, period, tag (PPQ 48)                                                                                                                                                                                                                                                        |
| `i`       | synth layer       | `i<n>` = synth number, or sub-commands below                                                                                                                                                                                                                                      |
| `I`       | ratio             | float (FM)                                                                                                                                                                                                                                                                        |
| `j`       | tempo             | BPM                                                                                                                                                                                                                                                                               |
| `k`       | chorus            | level, max_delay, lfo_freq, depth                                                                                                                                                                                                                                                 |
| `K`       | patch number      | 0–257 ROM, 1024+ user                                                                                                                                                                                                                                                             |
| `l`       | velocity          | float. 0 = note off                                                                                                                                                                                                                                                               |
| `L`       | mod source        | osc                                                                                                                                                                                                                                                                               |
| `m`       | portamento        | ms                                                                                                                                                                                                                                                                                |
| `M`       | echo              | level, delay_ms, max_delay_ms, feedback, filter_coef                                                                                                                                                                                                                              |
| `n`       | MIDI note         | float                                                                                                                                                                                                                                                                             |
| `N`       | latency           | ms                                                                                                                                                                                                                                                                                |
| `o`       | algorithm         | DX7 algorithm                                                                                                                                                                                                                                                                     |
| `O`       | algo sources      | list                                                                                                                                                                                                                                                                              |
| `p`       | preset            | PCM / partials preset                                                                                                                                                                                                                                                             |
| `P`       | phase             | float                                                                                                                                                                                                                                                                             |
| `Q`       | pan coefs         | coef list (0 = L, 1 = R)                                                                                                                                                                                                                                                          |
| `r`       | voices            | list                                                                                                                                                                                                                                                                              |
| `R`       | resonance         | Q                                                                                                                                                                                                                                                                                 |
| `s`       | pitch bend        | global, **octaves**                                                                                                                                                                                                                                                               |
| `S`       | reset             | bitmask: 4096 sequencer, 8192 all oscs, 16384 timebase, 32768 AMY, 65536 events, 131072 all notes, 262144 synths, 524288 patch, 1 048 576 queue (`amy.h:307-315`). Values below 4096 = reset that osc                                                                             |
| `t`       | time              | ms (sysclock)                                                                                                                                                                                                                                                                     |
| `T` / `X` | eg0 / eg1 type    | 0 normal, 1 linear, 2 DX7, 3 true exponential                                                                                                                                                                                                                                     |
| `u`       | store user patch  | rest of message is the patch string (with `K` = number)                                                                                                                                                                                                                           |
| `v`       | osc               | int (wraps modulo `AMY_OSCS + 1`)                                                                                                                                                                                                                                                 |
| `V`       | bus volumes       | list of 4                                                                                                                                                                                                                                                                         |
| `w`       | wave              | 0 SINE, 1 PULSE, 2 SAW_DOWN, 3 SAW_UP, 4 TRIANGLE, 5 NOISE, 6 KS, 7 PCM, 8 ALGO, 9 PARTIAL, 10 BYO_PARTIALS, 11 INTERP_PARTIALS, 12/13 AUDIO_IN0/1, 14/15 AUDIO_EXT0/1, 16 AMY_MIDI, 17 PCM_LEFT, 18 PCM_RIGHT, 19 WAVETABLE, 20 SILENT, 21 CUSTOM, 22 WAVE_OFF (`amy.h:252-275`) |
| `x`       | EQ                | low, mid, high dB                                                                                                                                                                                                                                                                 |
| `y`       | bus               | 0..3                                                                                                                                                                                                                                                                              |
| `z`       | transfer layer    | below                                                                                                                                                                                                                                                                             |
| `Z`       | end of message    |                                                                                                                                                                                                                                                                                   |

Unused letters: `C`, `J`, `q`, `Y`. Reserved by other hosts: `g`, `U`, `W`.

**Synth-layer `i` sub-commands** (`parse.c:438-460`): `id` delay ms, `if` flags (1 MIDI drums,
2 ignore note-offs, 4 negate pedal), `ig` CV trigger, `im` grab MIDI notes, `iM` note source,
`in` oscs per voice, `ip` pedal, `it` to_synth, `iv` num voices, `iy` bus, `ic`/`io` MIDI CC/note
mapping (`ic<code>,<log>,<min>,<max>,<offset>,<wire>`, `ic255` clears).

**Transfer-layer `z`** (`parse.c:463-620`): `z<preset>,<frames>,<sr>,<midinote>,<loopstart>,<loopend>`
starts a raw base64 sample upload into a RAM preset (frames 0 = unload). `zT<name>,<size>` uploads a
file. `zF<preset>,<file>,<midinote>` makes a file-streamed preset from a WAV path. `zS…`/`zO`
sample a bus to RAM / stop. `zD[file]` dumps state or a file as SysEx. `zA` and `zP` are
AMYboard/MicroPython hooks. `zY1`/`zY0` sequencer start/stop.

Example, set synth 1 filter cutoff to 1 kHz with Q 2: `i1F1000R2Z`. Example, reverb on bus 0:
`y0h0.5,0.85,0.5,3000Z`.

### Does SysEx work on MD-7?

The SysEx handler exists in this copy: `parse_sysex()` in `main/amy/amy_midi.c:225-291`.

- Framing: `F0 00 03 45 <ASCII wire message> F7`. The manufacturer ID 00 03 45 is "SPSS"
  (shorepine).
- On non-Tulip/AMYboard builds the payload is passed straight to `amy_add_message()` (`:284`).
  `zB[n]` = reboot hook. `zI` = ping, which replies `F0 00 03 45 'O' 'K' F7` via `midi_out()`.
  Buffer `MAX_SYSEX_BYTES = 16384` (`amy_midi.h:24`).
- **Not reachable on MD-7.** AMY's UART MIDI is configured with `midi_in = -1` (no RX pin). The
  USB-MIDI device and BLE-MIDI paths never feed received bytes into
  `convert_midi_bytes_to_messages()` / `amy_process_single_midi_byte()` (`amy_midi.c:293`, `:371`).
  A firmware change that forwards USB/BLE MIDI RX bytes into `amy_process_single_midi_byte()`
  would enable AMY-over-SysEx without any new protocol. Caveats: it would bypass the bridge's
  bookkeeping (`s_active_synth`, sticky overrides, bus shares). Reverse direction: `zI` replies and
  `zD` dumps go through AMY's own `midi_out()` (`amy_midi.c:645-695`). On this build that writes
  only to AMY's MIDI UART (UART1, 31 250 baud, no TX pin configured), not to the MD-7 USB/BLE
  `midi_out.c`, so replies would also need re-routing.

---

## 14. Things an editor must know (summary)

1. The sound parameter set reachable today is: patch 0–257, master volume, cutoff, resonance,
   filter type/env/kbd/LFO, ADSR, vibrato, octave, bend, sustain. FX params 0x01–0x05 do nothing.
2. Overrides are global and sticky, cannot be read back, and are not stored per patch. Board C
   has no persistence for any sound parameter (doc 06).
3. Several header comments disagree with the code: BPM byte order, REQ_STATUS/SLOT_INFO/
   DIAG_TONE/MIDI_STATUS lengths, DRUM_PATTERN payload, VU rate, UART baud. Trust the code.
4. Probable octave-vs-semitone unit mismatch on `pitch_bend` (§2), and a mic recorder sample
   truncation bug (§12).
