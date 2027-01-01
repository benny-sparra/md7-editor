# 01 — MD-7 product and hardware overview

Sources: machdevices.com (collection page, product page, `/pages/md-7-specification`,
`/pages/firmware-update`, read 2026-12-01), the user manual in
`md7_display/docs/manual/MD-7_User_Manual_EN.html`, and
`md7_display/docs/SYNTHESIZER_ARCHITECTURE.md`.

## Product

| Item               | Value                                                                                                                      |
| ------------------ | -------------------------------------------------------------------------------------------------------------------------- |
| Name               | MD-7 Pocket Synthesizer (Mach Devices)                                                                                     |
| Store URL          | https://machdevices.com/products/md-7-pocket-synthesizer                                                                   |
| Price              | £310.00 GBP                                                                                                                |
| Variants           | Silver, Black, White, Development Kit Silver, Development Kit Black (only Dev Kit Silver in stock at time of reading)      |
| Development Kit    | Same features; includes simplified schematics and in-depth tech support; may have cosmetic marks                           |
| Warranty / returns | 1 year / 30 days                                                                                                           |
| Support pages      | Firmware (`/pages/firmware-update`), Manual (`/pages/manual`, embeds the PDF), Specification (`/pages/md-7-specification`) |
| Open source        | All firmware on GitHub (`moriarty486/md7_*`)                                                                               |

Only one product is listed in the store (the MD-7).

### Marketing claims worth knowing for an editor

- "258 patches" built in (AMY: 128 Juno-106 + 128 DX7 + piano + "amyboard"), plus user WAVs as
  playable 8-voice samples. M0 steps through the whole bank one patch per detent; scrolling past
  the factory bank goes into user WAV slots. Selected patch survives power-off.
- Free Play: M1 expression disc can drive "any of twelve parameters from bend and filter to a
  full ADSR". AUX1 cycles Free Play → Strum → Arp (arp 40–240 BPM in eighths).
- Drum Looper: 16 steps, 7 voices, 21 built-in drums (GM drum map), any voice replaceable with
  an SD WAV; per-voice pitch −12..+12 semitones, pan in 17 positions, volume; tempo presets
  60/80/100/120/140/160/180 BPM, or continuous 60–400 BPM.
- Turntable (DJ): M1 is a 33⅓ RPM platter; M0 pitch ±50 % over 101 detents.
- MIDI: "Every key sends MIDI over USB or Wireless on any channel from 1 to 16". Discs can be
  mouse scroll / pointer / CC.
- Spec sheet: "USB-MIDI … Class-compliant, no driver required; channels 1–16; CC 1 and CC 7".
- Settings persistence: "Patch, volume and settings are saved as you work and restored after power-off".

**There is no mention anywhere (site, manual, firmware) of SysEx, MIDI input, a patch editor,
patch dump, or companion app.** The only browser tool is the Web Serial firmware flasher.

## Hardware summary (from spec sheet)

| Area        | Detail                                                                                                                      |
| ----------- | --------------------------------------------------------------------------------------------------------------------------- |
| MCUs        | 3 boards: A = ESP32-S3 N16R8 (display/keys/UI master), C = ESP32-S3 N16R8 (sound engine), B = ESP32 4 MB (motor FOC)        |
| Display     | 1.65" IPS 428 × 142 px, 273 PPI (NV3007 controller, SPI)                                                                    |
| Keys        | 13 velocity-sensitive 18 mm pads: one chromatic octave C–B + "C5 / high C" (MIDI 72); plus Fn, AUX1, AUX2, AUX3             |
| Discs       | 2 × 62 mm BLDC FOC motor discs (M0 left, M1 right), magnetic absolute angle sensor each, 1 kHz loop, 36-notch reference rim |
| LEDs        | 18 × WS2812 RGB (brightness 0–100 %), 4 guidance LEDs beside AUX buttons                                                    |
| Codec       | ES8388, 48 kHz / 16-bit stereo, MCLK 12.288 MHz; OUT1 → headphone, OUT2 → 2 × NS4150C speaker amps                          |
| Outputs     | Stereo speakers (2 × 8 Ω 1 W), 3.5 mm TRS stereo out (plug detect, separate stored volumes)                                 |
| Storage     | microSD/SDHC/SDXC, FAT12/16/32 or exFAT                                                                                     |
| WAV support | RIFF PCM 16-bit mono/stereo, any rate (resampled to 48 kHz); no 24/32-bit, no compressed                                    |
| Wireless    | BLE ("Wireless MIDI 5.0") on the sound-engine board; Wi-Fi hardware present but never started                               |
| Power       | USB-C Power In, 5 V 2 A; no battery, no power switch                                                                        |

### Ports (important for an editor's transport choice)

| Port                  | Wired to                           | Function                                                                                                                       |
| --------------------- | ---------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| USB-C **Power In**    | Board A (ESP32-S3 USB-Serial-JTAG) | Power; Board A firmware updates; Board A **debug text console** (see `02-external-interfaces.md`)                              |
| USB-C **Data**        | Board C (ESP32-S3 OTG)             | Either USB-MIDI+HID **device** or USB-audio **host** (mutually exclusive, switching reboots Board C); Board C firmware updates |
| USB-C service (front) | Board B                            | Motor controller firmware updates                                                                                              |

## Controls and modes (from manual)

Fn (hold) opens the mode menu: M0 picks the mode, M1 sets that mode's volume, release Fn to enter.
Since firmware 1.0.5 the menu calls Free Play **Synthesizer**.

| Mode (UI name) | Internal `SYNTH_MODE_*` | AUX1                                               | AUX2                                  | AUX3                                             |
| -------------- | ----------------------- | -------------------------------------------------- | ------------------------------------- | ------------------------------------------------ |
| Free Play      | `FREE_PLAY`             | Cycle Free Play → Strum → Arp                      | Open/close sound browser              | Choose the M1 expression parameter               |
| Drum Looper    | `LOOPER`                | Sound menu for selected voice                      | Tap: next BPM preset · Hold: BPM edit | Play / pause                                     |
| Beat & Sampler | `BEAT_SAMPLER`          | Kit: load WAV · Loader: load file · Picker: assign | Kit: assign patch to key · else back  | Loader: record USB mic · Picker: clear key       |
| Sequencer      | `SEQUENCER`             | Tap mute track · 2× FX popup · Hold clear track    | Tap play/stop · 2× track settings     | Tap record · 2× master settings · Hold clear all |
| Turntable      | `DJ_MIXER`              | Load next WAV                                      | WAV browser                           | Platter on/off                                   |
| MIDI / USB     | `MIDI`                  | Next row                                           | Previous row                          | Change value                                     |
| Settings       | `SETTINGS`              | Act on highlighted row                             | —                                     | —                                                |

On config pages keys act as shortcuts: C/C# = row fwd/back, D/D# = value back/fwd.

Settings rows: USB-Audio (on/off; reboots Board C), LED Bright (0–100 %), Disc Notch Zero
(calibration; Fn saves), Diagnostics (factory self-test). Firmware 1.0.5 renames some and adds
others: see section 10 of `05-board-a-modes-and-parameters.md`.

Full per-mode parameter detail: `05-board-a-modes-and-parameters.md`.

## Firmware update path

`https://machdevices.com/pages/firmware-update` is an in-browser (Chrome/Edge, Web Serial,
esptool-js-style) flasher: merged `.bin` at 0x0 or Intel `.hex`, multiple bins with offsets,
115200–921600 baud, bootloader via BOOT+RESET. Each MCU is flashed separately via its own port.
This proves Web Serial access to each board is already an accepted user workflow — relevant if an
editor talks to the device over Web Serial rather than Web MIDI.
