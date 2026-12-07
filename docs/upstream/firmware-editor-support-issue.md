# Upstream issue: firmware support for a web editor

Target: `moriarty486/md7_sound_engine_amy` (Board C owns the USB-MIDI / BLE-MIDI endpoint).
Status: posted 2026-12-02 as https://github.com/moriarty486/md7_sound_engine_amy/issues/1. The
owner replied by giving us write access; what has been done since is in
[`firmware-progress.md`](firmware-progress.md).

---

**Title:** Feature request: MIDI input (SysEx/CC) so a web editor can read and set parameters

**Body:**

Hi! I'm building an open-source browser editor for the MD-7, using Web MIDI. While reading the
firmware I found that the MD-7 can't be controlled from a computer yet, so I'd like to propose the
firmware support an editor would need. Very happy to help with PRs if you're open to it.

### What the firmware does today (commits as of 2026-12-01)

- USB-MIDI (`usb_midi_dev.c`) and BLE-MIDI (`ble_midi.c`) are **output only**: note on/off, CC1
  mirroring velocity, and CC123. Nothing reads the USB MIDI OUT endpoint (`tud_midi_stream_read`
  is never called). Writes to the BLE-MIDI characteristic are acknowledged and dropped
  (`ble_midi.c` `ESP_GATTS_WRITE_EVT`).
- AMY's SysEx parser (`F0 00 03 45 … F7`, `amy/amy_midi.c` `parse_sysex`) is compiled in but
  never fed, because `cfg.midi_in = -1` and no USB/BLE bytes are passed to it.
- The Free Play sound settings (filter, resonance, type, env/key/LFO amounts, vibrato, ADSR) are
  global overrides held in RAM on Board A. They aren't stored per patch and can't be read back.
- Sequencer and drum-looper patterns are RAM only and are lost on power-off.

### Requested, in priority order

1. **Accept MIDI input on USB and BLE.** Pass received bytes into a parser on Board C.
2. **An MD-7 SysEx (or NRPN/CC) parameter interface** that goes through **Board A**, so the
   device UI stays in sync. For example, Board C forwards a new `CMD_REMOTE_*` frame to Board A,
   which applies it exactly as if the knob had moved. Minimum set:
   - patch select (0–257 plus user slots 258–359), or plain Program Change
   - the 12 Free Play M1 parameters (`PARAM_FILTER_*`, `PARAM_VIBRATO`, `PARAM_ADSR_*`)
   - a "request dump" message that replies with current values, so the editor can show the real state
3. **Effects:** implement `PARAM_FX_TYPE/MIX/TIME/FEEDBACK/RATE` on Board C. AMY already supports
   reverb (`h`), chorus (`k`), echo (`M`) and EQ (`x`). Today `uart_slave_c.c` drops these ids,
   so reverb and echo stay at 0.
4. **Persistence:** store the Free Play overrides per patch (or as user patches), and add
   save/load for sequencer and looper patterns (SD JSON would let the editor manage them offline).
5. **Settings over MIDI:** MIDI channel, volumes, LED brightness, dual out, disc control/feature.

A device inquiry reply (`F0 7E 7F 06 01 F7` → identity with firmware versions of A/B/C) would
also help the editor detect the MD-7 and check compatibility.

### Related bugs noticed along the way

- `CMD_MIDI_CC` (0x62) has no handler in `uart_slave_c.c`, so the MIDI page's "MIDI CC7" disc
  feature sends nothing, although the manual and spec list CC7.
- The USB serial string is hard-coded to `MD7-0001`, so two units on one computer can't be told
  apart.
- Possibly worth checking on hardware: pitch bend appears to be written in semitones where AMY's
  `pitch_bend` expects octaves. Also, `mic_recorder.c` stores int16 samples in a `uint8_t *`
  ring buffer.

Thanks for making the firmware open!
