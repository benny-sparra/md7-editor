# 08 — Factory patch sources (Juno 0–127, DX7 128–255)

What is inside the MD-7's 256 synth patches, where their editable source parameters come from,
and how much of each patch an editor could show and change. Researched 2026-12-03.

Sources:

- MD-7 firmware table: `md7_sound_engine_amy/main/amy/patches.h` at `a169f97` (the same commit as
  docs 04–07). GPL-3.0.
- Upstream AMY generator and source data: https://github.com/shorepine/amy at `9d437db`
  (2026-12-03). MIT. Files: `amy/juno.py` (Juno sysex table and converter), `amy/fm.py` (DX7
  converter), `amy/default-dx7-patches.bin` (DX7 voices), `amy/headers.py` `make_patches()`.

The firmware's `patch_commands[]` holds AMY wire strings (doc 04 §13). These are generated output,
not the patch parameters. Both banks were generated from full source parameter sets that upstream
AMY still ships, and those are what an editor should edit.

## Summary

| Bank         | Source                                                    | Source params              | Firmware string vs source                                                                 |
| ------------ | --------------------------------------------------------- | -------------------------- | ----------------------------------------------------------------------------------------- |
| 0–127 Juno   | `_PATCHES` in `amy/juno.py`: 18-byte Juno-106 patch sysex | 16 sliders, 2 switch bytes | **128/128 byte-identical** when regenerated (see §1.3). Lossless and invertible           |
| 128–255 DX7  | `default-dx7-patches.bin` voices 0–127, 156-byte VCED     | 155 (6 ops × 21 + 29)      | Names 128/128 match. Carried params all match (§2.2). Seven params never reach the engine |
| 256 piano    | `make_piano_patch()`: interpolated partials preset        | none worth editing         | Locally trimmed to amp 0.25                                                               |
| 257 amyboard | `make_amyboard_patch()`                                   | hand-written AMY string    | —                                                                                         |

**The bank is the Juno-106 factory set, not the Juno-6.** The names are the Juno-106 preset
numbers A11–B88, the source is Juno-106 patch sysex, and AMY's own header says "juno 106". The
Juno-6 had no patch memory. Earlier docs called it Juno-6; the editor's bank id is now `juno106`.

## 1. Juno bank (0–127)

### 1.1 Source format

Each patch is 18 bytes, the Juno-106 tone-data layout (`JunoPatch.FIELDS`, `BITS1`, `BITS2`):

| Byte | Field            | Range  | Notes                                                                                                                                                          |
| ---: | ---------------- | ------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
|    0 | `lfo_rate`       | 0..127 |                                                                                                                                                                |
|    1 | `lfo_delay_time` | 0..127 |                                                                                                                                                                |
|    2 | `dco_lfo`        | 0..127 | LFO → pitch                                                                                                                                                    |
|    3 | `dco_pwm`        | 0..127 | PWM depth (LFO or manual, see byte 17 bit 0)                                                                                                                   |
|    4 | `dco_noise`      | 0..127 | Noise level                                                                                                                                                    |
|    5 | `vcf_freq`       | 0..127 | Cutoff                                                                                                                                                         |
|    6 | `vcf_res`        | 0..127 | Resonance                                                                                                                                                      |
|    7 | `vcf_env`        | 0..127 | Envelope → cutoff                                                                                                                                              |
|    8 | `vcf_lfo`        | 0..127 | LFO → cutoff                                                                                                                                                   |
|    9 | `vcf_kbd`        | 0..127 | Key follow                                                                                                                                                     |
|   10 | `vca_level`      | 0..127 |                                                                                                                                                                |
|   11 | `env_a`          | 0..127 |                                                                                                                                                                |
|   12 | `env_d`          | 0..127 |                                                                                                                                                                |
|   13 | `env_s`          | 0..127 |                                                                                                                                                                |
|   14 | `env_r`          | 0..127 |                                                                                                                                                                |
|   15 | `dco_sub`        | 0..127 | Sub-oscillator level                                                                                                                                           |
|   16 | switches 1       | bits   | b0 16′, b1 8′, b2 4′, b3 pulse, b4 saw; b5–6 chorus `[2,0,1,0][v>>5]` (0 off, 1 I, 2 II)                                                                       |
|   17 | switches 2       | bits   | b0 PWM manual (else LFO), b1 VCF env negative, b2 VCA gate (else env); b3–4 HPF `[3,2,1,0][v>>3]`; b5 "cheap" LPF12 (AMY extension, unused by the factory set) |

### 1.2 How the bytes become sound (as built into the MD-7)

Six oscillators per voice: 0 control (silent; carries the VCF and the VCA envelope), 1 LFO
(triangle), 2 pulse, 3 saw, 4 sub (pulse, half frequency), 5 noise. The conversions, with `x =
byte / 127`:

| Control   | AMY value                                                                                        |
| --------- | ------------------------------------------------------------------------------------------------ |
| LFO rate  | `0.6 × 2^(0.04 × 127x) − 0.1` Hz                                                                 |
| LFO delay | osc 1 eg0 `18 × 2^(0.066 × 127x) − 13` ms ramp                                                   |
| DCO range | base 440 Hz (8′), 220 (16′), 880 (4′); sub at half                                               |
| DCO LFO   | freq mod coef `0.03x`                                                                            |
| PWM       | duty `0.5 + 0.5 × manual`, LFO duty coef `0.5 × lfo`                                             |
| Pulse/saw | amp 1 or 0 (switch)                                                                              |
| Sub/noise | amp `x`                                                                                          |
| VCF freq  | `13 × 2^(0.0938 × 127x)` Hz, then `× 2^(0.75 × kbd)` (key-follow reference moved C4 → A4)        |
| VCF res   | Q `0.7 × 2^(4x)`                                                                                 |
| VCF env   | eg0 coef `±11x` (eg1 when VCA gate is on)                                                        |
| VCF LFO   | mod coef `1.25x`                                                                                 |
| VCF kbd   | note coef `x`                                                                                    |
| VCA level | amp `x`                                                                                          |
| ADSR      | A `6 + 8 × 127x` ms, D `80 × 2^(0.085 × 127x) − 80` ms, S `x`, R `70 × 2^(0.066 × 127x) − 70` ms |
| HPF       | bus EQ (dB): 0 → `7,−3,−3`, 1 → flat, 2 → `−8,0,0`, 3 → `−15,8,8`                                |
| Chorus    | off `k0`; I `k1,,0.5,0.5`; II `k1,,0.83,0.5` (global, not per synth)                             |

The HPF and chorus are global AMY effects, so a Juno patch changes them for everything on the bus.

### 1.3 Verification

An independent re-implementation of the formulas above, fed the 128 sysex entries, reproduces all
128 firmware strings byte for byte. One condition applies: upstream has since added
`_PATCH_GAIN_MODS`, which cuts `vca_level` to 0.2× or 0.04× on 32 loud patches. The MD-7 table
predates it, so its levels are the untrimmed ones. Upstream has also moved the DCO base from 440 Hz
to 261.63 Hz (`ZERO_LOGFREQ_IN_HZ`). The MD-7's vendored engine is consistent with 440.

## 2. DX7 bank (128–255)

### 2.1 Source format

`default-dx7-patches.bin` holds 1024 unpacked 156-byte voices (DX7 VCED order, from dx7db/learnfm).
MD-7 patch `128 + n` is voice `n`. All 128 names (bytes 145–154) match the firmware table.

Per voice: six operators of 21 bytes each, **operator 6 first**: EG rates ×4, EG levels ×4, level
scaling break point, left/right depth, left/right curve, rate scaling, amp-mod sensitivity, key
velocity sensitivity, output level, mode (0 ratio, 1 fixed), coarse, fine, detune. Then from
byte 126: pitch EG rates ×4 and levels ×4, algorithm (0–31), feedback (0–7), osc key sync, LFO
speed, delay, pitch-mod depth, amp-mod depth, sync, wave (0–5), pitch-mod sensitivity, transpose,
name ×10.

### 2.2 What reaches the MD-7 engine

The MD-7 strings came from an older `fm.py` than upstream's, run against an AMY engine with no
`dx7_scale` support. Eight oscillators per voice: 0 algorithm (carries the pitch EG and feedback),
1 LFO, 2–7 operators 6..1.

Carried, and checked against the source for all 128 voices (no mismatches): algorithm, feedback
(`0.00125 × 2^fb`), LFO wave and speed, each operator's output level (`2 × 2^((L − 99)/8)`), and
its ratio (`coarse × (1 + (fine + (detune − 7)/8)/100)`, coarse 0 = 0.5) or fixed frequency
(`10^((coarse & 3) + (fine + (detune − 7)/8)/100)` Hz). Also carried but not re-derived here:
operator EG rates/levels (converted to breakpoints), pitch EG, pitch-mod depth × sensitivity, and
LFO amp modulation (non-zero on 35 operators).

**Dropped**: in the source, but they never reach the MD-7 engine. Counts are how many of the 128
factory voices use a non-neutral value:

| Parameter                  | Use in the bank |
| -------------------------- | --------------- |
| Keyboard level scaling     | 215 operators   |
| Keyboard rate scaling      | 487 operators   |
| Key velocity sensitivity   | 360 operators   |
| LFO delay                  | 70 voices       |
| Transpose                  | 42 voices       |
| Osc key sync, LFO key sync | not counted     |

Velocity instead scales the whole voice through osc 0. Upstream AMY now supports all of these
except transpose and sync. Using them would mean the MD-7 updating its vendored AMY and
regenerating `patches.h`.

`dx7ToAmy` (`src/lib/patches/dx7-amy.ts`) is a port of that older `fm.py` (AMY `9cdf615`, the
parent of the `dx7_scale` commit; `fm.py` unchanged since `b695f8e`). It reproduces all 128 factory
strings byte for byte, against a fixture generated from upstream's Python
(`scripts/gen-dx7-amy.ts`) and, at test time, the firmware's table (`conformance/patches.test.ts`).

The conversion is one-way: EG breakpoints and the rounded amps can't be turned back into DX7 bytes
exactly. An editor should edit the 156-byte voice and generate the AMY string from it.

## 3. What a synthesis editor still needs

- **Data**: none missing. The editor carries the source bytes of both banks in
  `src/lib/patches/factory-sources.ts`, generated from AMY (MIT, credited in
  `THIRD_PARTY_NOTICES.md`) by `scripts/gen-patch-sources.ts`, not from the firmware (GPL-3.0).
  `juno.ts` and `dx7.ts` decode them to named parameters and encode them back byte for byte.
  Both bytes-to-AMY-string conversions now exist: `junoToAmy` (§1.2) and `dx7ToAmy`, a port of
  `fm.py` at the MD-7's older behaviour (the §2.2 subset).
- **Transport**: none. AMY can store a user patch (`u` with `K1024+`, doc 04 §13), but nothing
  feeds incoming USB/BLE MIDI or SysEx to it (doc 09). The Free Play overrides (doc 04 §5) would
  still sit on top of any patch sent.
- **Persistence**: none. User patches would live in AMY RAM until reboot.
- **Budget**: the MD-7 gives the melodic synth 4 voices (Juno 6 oscs/voice, DX7 8). A user patch
  must keep to that layout to fit the 120-osc pool (doc 04 §3).
- **Unverified, worth checking on hardware**: the Free Play ADSR override writes eg0 on each
  voice's base osc. For Juno that is the VCA envelope. For DX7, osc 0's eg0 is the **pitch** EG, so
  the Free Play ADSR may bend pitch on DX7 patches rather than shape amplitude.
