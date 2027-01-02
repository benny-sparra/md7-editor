# MD-7 Editor

**An independent, browser-based editor for the Mach Devices MD-7.** Build kits from your own samples,
play and shape its synth patches, and see its screen live, with nothing to install.

**[Open the editor](https://md-7-editor.com/)** ·
[Try it without an MD-7](https://md-7-editor.com/?emulator=1) ·
[Report a problem](https://github.com/benny-sparra/md7-editor/issues/new/choose)

![The editor's Home screen, with a line drawing of the MD-7 beside three steps: learn, build and apply](docs/images/home.webp)

Everything runs in your browser: your card and samples stay on your computer. The editor does what
the current MD-7 firmware allows, and says so when something needs a firmware update rather than
faking it.

## A look around

|                                                Pads: put a sample on each key                                                 |                                                  Samples: slice a loop into a kit                                                  |
| :---------------------------------------------------------------------------------------------------------------------------: | :--------------------------------------------------------------------------------------------------------------------------------: |
|    ![The Pads screen, with samples on the MD-7's keys and the waveform of a drum break above them](docs/images/pads.webp)     |             ![A drum break cut into 13 pieces on its waveform, one for each key from C4 to C5](docs/images/slice.webp)             |
|                                             **Synth: play and shape the patches**                                             |                                              **MD-7 Screen: see and control it live**                                              |
| ![The Synth screen with the Sound design window open, showing filter, envelope and performance dials](docs/images/synth.webp) | ![The MD-7 Screen window showing the Synthesizer page's dials, with a list of the MD-7's modes beside it](docs/images/screen.webp) |

## What it does

- **Card:** open the root folder of the MD-7's SD card, check it the way the firmware will read it
  at boot, fix the problems it finds, and save the changes back in place.
- **Samples:** import WAVs one at a time, as zips or as whole folders, or record a microphone or an
  audio interface, convert them to the format the MD-7 plays, and assign them to the user slots (258–359). The sample library is kept in the
  browser and can be exported as one zip.
- **Pads:** assign the 13 keys (C4–C5) to slots on a drawing of the device, and play them. With the
  MD-7 plugged in over USB, the keys light as you play the hardware, with velocity and channel.
- **Synth:** browse and search the 258 factory patches by bank, step through and play
  them in the browser or on a connected MD-7, change them in the browser, save the changes to the
  SD card, and keep favourites, tags and your own names for them. The MD-7 can't play changed patches from its card
  until a later firmware release. The Sound design window, open over any screen, shapes a connected
  MD-7's sound.
- **MD-7 Screen:** see each of the MD-7's modes as its own screen shows them, live from a connected
  MD-7 or as a guide without one.
- **MIDI log:** see every message the MD-7 sends.
- **Offline:** after one visit the editor opens with no internet connection, and Chrome and Edge
  can install it as an app from the address bar.

The card reader and writer are tested against the MD-7 firmware's own code, so what the editor shows
is what the device will do. [conformance/README.md](conformance/README.md) explains how.

## Try it without an MD-7

[Open the editor with its emulator](https://md-7-editor.com/?emulator=1) for a virtual MD-7 and a demo
card in place of hardware. On any copy of the editor, add `?emulator=1` to the address.

## Which firmware you need

**Use firmware 1.0.1 or later.** Units that come with 1.0.3 are ready to use. To see what yours has,
open Settings → Firmware on the MD-7 (Firmware Update since 1.0.5): Board A and Board C are the ones
the editor needs. You can update them from
[Mach Devices' updater](https://machdevices.com/pages/firmware-update).

| Firmware                         | What the editor can do                                                                                                                                                                      |
| -------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Any                              | Prepare a card in your computer, and play patches in the browser                                                                                                                            |
| 1.0.1 or later                   | Over USB: play the MD-7, read and change its sound and settings live, read and save its SD card without taking it out, show its screen and switch its mode                                  |
| 1.0.5 or later, not released yet | Build beats on the Drum Looper from the MD-7 Screen window, and connect with one USB lead: Power In then carries both power and MIDI. Until then, the editor connects through the Data port |

No firmware can do these yet:

- **Edited patches:** you can save them to a card in your computer's reader, but the MD-7 goes on
  playing the factory versions.
- **Effects:** the editor can't change them, so its Effects screen isn't in the menu yet.

When you connect, Chrome asks to let the site control and reprogram your MIDI devices. The editor
asks for SysEx access because live editing, the MD-7's screen and USB sync all use it
([docs/plan/sysex-sync.md](docs/plan/sysex-sync.md)).

To edit a card in your computer, take it out of the MD-7, edit it here and put it back. Firmware
1.0.1 reads it again when it goes in; older firmware reads it only when the MD-7 is switched on.

## Browser support

Use Chrome, Edge or another Chromium browser. Opening the card needs the File System Access API,
and talking to the MD-7 needs Web MIDI, which only Chromium browsers provide together. Firefox
loads the editor and explains what it can't do there.

## Translations

The editor is available in English (UK and US), French, Spanish, German, Brazilian Portuguese,
Ukrainian and Simplified Chinese. It opens in your browser's language, and you can change it in
Settings. If a translation is wrong, unclear or unusual, please
[open an issue](https://github.com/benny-sparra/md7-editor/issues).

## Privacy

The live site counts page views with cookie-free Cloudflare Web Analytics, which you can turn off in
the editor's settings. Your cards, samples, sets and MIDI are never sent anywhere. See
[PRIVACY.md](PRIVACY.md).

## Contributing

Bug reports and pull requests are welcome. [CONTRIBUTING.md](CONTRIBUTING.md) covers setting up the
project, the checks to run and how the source is organised, and [AGENTS.md](AGENTS.md) records the
repository's conventions. Please report security problems privately, as
[SECURITY.md](SECURITY.md) describes. [docs/deployment.md](docs/deployment.md) covers how the
site is built and served.

## Licence

[MIT](LICENSE). Third-party material bundled with the editor keeps its own terms; see
[THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

This is an unofficial, independent project. It is not affiliated with or endorsed by Mach Devices.
MD-7 and Mach Devices are names of their owner, used only to say which device the editor is for.
