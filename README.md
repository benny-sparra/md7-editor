# MD-7 Editor

An independent, browser-based editor for the Mach Devices MD-7. Prepare the MD-7's SD card
(samples, user slots and the 13-key kit), browse the factory patches, and watch what the device
sends over MIDI. Everything runs in your browser: your card and samples stay on your computer.

The editor does what the current MD-7 firmware allows, and says so when something needs a firmware
update rather than faking it.

## What it does

- **Card:** open the root folder of the MD-7's SD card, check it the way the firmware will read it
  at boot, fix the problems it finds, and save the changes back in place.
- **Samples:** import WAVs one at a time, as zips or as whole folders, convert them to the format
  the MD-7 plays, and assign them to the user slots (258–359). The sample library is kept in the
  browser and can be exported as one zip.
- **Pads:** assign the 13 keys (C4–C5) to slots on a drawing of the device, and play them. With the
  MD-7 plugged in over USB, the keys light as you play the hardware, with velocity and channel.
- **Synth:** browse and search the 258 factory patches by bank, step through and play
  them in the browser or on a connected MD-7, change them in the browser, save the changes to the
  SD card, and keep favourites and tags. The MD-7 needs a firmware update to play changed patches
  from its card. The Sound design window, open over any screen, shapes a connected MD-7's sound.
- **MIDI log:** see every message the MD-7 sends.

### What needs a firmware update

Released MD-7 firmware is MIDI output-only: it sends notes and a velocity mirror, but accepts no
MIDI, SysEx or parameter changes. MIDI input and a Device Inquiry reply are on the firmware's
`main` branch but not yet released. So the editor cannot yet edit sounds, effects or settings live, or send
patches to the device. Those screens are shown but disabled until the firmware supports them. The
request is tracked upstream in
[moriarty486/md7_sound_engine_amy#1](https://github.com/moriarty486/md7_sound_engine_amy/issues/1).

When you connect, Chrome asks to let the site control and reprogram your MIDI devices. The editor
asks for SysEx access because the planned editing and USB sync protocol uses it
([docs/plan/sysex-sync.md](docs/plan/sysex-sync.md)).

The MD-7 reads its kit and slots only when it boots, so the card workflow is: take the card out,
edit it here, put it back, power the MD-7 on.

## Browser support

Use Chrome, Edge or another Chromium browser. Opening the card needs the File System Access API,
and talking to the MD-7 needs Web MIDI, which only Chromium browsers provide together. Firefox
loads the editor and explains what it can't do there.

## Try it without an MD-7

Add `?emulator=1` to the address to start the emulator: a virtual MD-7 and a demo card in place
of hardware.

## Translations

The editor is available in English (UK and US), French, Spanish, German, Brazilian Portuguese,
Ukrainian and Simplified Chinese. It opens in your browser's language, and you can change it in
Settings. If a translation is wrong, unclear or unusual, please
[open an issue](https://github.com/benny-sparra/md7-editor/issues).

## Contributing

Bug reports and pull requests are welcome. [CONTRIBUTING.md](CONTRIBUTING.md) covers setting up the
project, the checks to run and how the source is organised, and [AGENTS.md](AGENTS.md) records the
repository's conventions. Please report security problems privately, as
[SECURITY.md](SECURITY.md) describes.

## Reads the card exactly as the firmware does

The card parser and writer are tested against the MD-7 sound-engine firmware's own manifest and WAV
code, compiled on your machine, so what the editor shows is what the device will do. See
[conformance/README.md](conformance/README.md) to run it.

## Deploy to Cloudflare

The site is served by Cloudflare Workers static assets, set up in `wrangler.jsonc`, with Workers
Builds building `main` from GitHub. Use `npm run build` as the build command, `npx wrangler deploy`
as the deploy command, and `dist/` is what gets published. There is no Worker code.

- **Screen addresses:** `public/_redirects` serves the editor for each screen's address (`/kit`,
  `/samples`). A unit test checks it lists every screen.
- **Not found:** any other path that has no file gets `public/404.html` with a 404 status, so a
  request for a chunk an old deployment named never gets the editor back in its place.
- **Headers:** `public/_headers` sets the security headers, allowing Web MIDI and no other
  permission, and caches the hashed files in `assets/` for a year. Its Content Security Policy
  keeps scripts, styles, fonts, images and requests on the site's own origin, except for Cloudflare
  Web Analytics; the fonts are served from `src/assets/fonts`.
  `src/test/security-headers.test.ts` holds every value, so a new remote origin means changing
  both files on purpose.
- **Production branch only:** Workers Builds publishes every build it makes to the live site, so the
  build fails when Cloudflare is building any branch other than `main` (`WORKERS_CI_BRANCH`). Also
  switch off builds for other branches in the Worker's build settings.
- **Page views:** set the build variable `VITE_CF_BEACON_TOKEN` to the site's token in Cloudflare Web
  Analytics to count page views. Without it, as in local builds and tests, the page loads nothing
  from there. Choose the JS snippet installation in Cloudflare, not the automatic setup, which would
  ignore the visitor's opt-out.

To try the production setup locally:

```bash
npm run build
```

```bash
npx wrangler dev
```

## Privacy

The live site counts page views with cookie-free Cloudflare Web Analytics, which you can turn off in
the editor's settings. Your cards, samples, sets and MIDI are never sent anywhere. See
[PRIVACY.md](PRIVACY.md).

## Licence

[MIT](LICENSE). Third-party material bundled with the editor keeps its own terms; see
[THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

This is an unofficial, independent project. It is not affiliated with or endorsed by Mach Devices.
MD-7 and Mach Devices are names of their owner, used only to say which device the editor is for.
