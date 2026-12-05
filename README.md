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
- **Kit:** assign the 13 keys (C4–C5) to slots on a drawing of the device, and play them. With the
  MD-7 plugged in over USB, the keys light as you play the hardware, with velocity and channel.
- **Patches:** browse the 258 factory patches by bank, search them, and keep favourites and notes.
- **MIDI log:** see every message the MD-7 sends.

### What needs a firmware update

The MD-7's MIDI is output-only today: it sends notes and a velocity mirror, but accepts no MIDI,
SysEx or parameter changes. So the editor cannot yet edit sounds, effects or settings live, or send
patches to the device. Those screens are shown but disabled until the firmware supports them. The
request is tracked upstream in
[moriarty486/md7_sound_engine_amy#1](https://github.com/moriarty486/md7_sound_engine_amy/issues/1).

The MD-7 reads its kit and slots only when it boots, so the card workflow is: take the card out,
edit it here, put it back, power the MD-7 on.

## Browser support

Use Chrome, Edge or another Chromium browser. Opening the card needs the File System Access API,
and talking to the MD-7 needs Web MIDI, which only Chromium browsers provide together. Firefox
loads the editor and explains what it can't do there.

## Try it without an MD-7

For now the editor starts with the emulator: a virtual MD-7 and a demo card in place of hardware.
Add `?emulator=0` to the address to use a real MD-7.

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
  keeps scripts, styles, fonts, images and requests on the site's own origin; the fonts are served
  from `src/assets/fonts`.
  `src/test/security-headers.test.ts` holds every value, so a new remote origin means changing
  both files on purpose.
- **Production branch only:** Workers Builds publishes every build it makes to the live site, so the
  build fails when Cloudflare is building any branch other than `main` (`WORKERS_CI_BRANCH`). Also
  switch off builds for other branches in the Worker's build settings.

To try the production setup locally:

```bash
npm run build
```

```bash
npx wrangler dev
```

## Licence

The editor's source code and documentation are released under the [MIT License](LICENSE). This
does not cover third-party material bundled with it, which keeps its own terms:

- **Factory patch data:** the Juno-106 and DX7 data in `src/lib/patches/factory-sources.ts` comes
  from [AMY](https://github.com/shorepine/amy) under its MIT licence; see
  [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
- **Fonts:** Chakra Petch, Sora and JetBrains Mono, in `src/assets/fonts/`, are under the SIL Open
  Font License 1.1 (`src/assets/fonts/OFL.txt`).

This is an unofficial, independent project. It is not affiliated with or endorsed by Mach Devices.
MD-7 and Mach Devices are names of their owner, used only to say which device the editor is for.
