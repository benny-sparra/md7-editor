# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

MD-7 owners: people who own a Mach Devices MD-7 pocket synthesizer and want to manage what it
plays from their computer. They sit at a desktop or laptop with the MD-7's SD card in a card
reader, and sometimes the MD-7 plugged in over USB. Their jobs: load and organise samples, set up
the 13-key kit, check the card will boot cleanly, browse the factory patches, and see what the
device is sending.

## Product Purpose

A free, public, browser-based editor for the MD-7, in the spirit of the FM1 editor and librarian
(fm1-editor.com). It does what the current firmware allows: edit the SD card (`load_info.json`
and WAVs) and listen to the device's MIDI output. Success is an owner preparing a card in minutes
and it booting on the device exactly as edited, with nothing silently dropped or broken.

## Positioning

It reads and writes the card exactly as the MD-7 firmware does: the parser and writer are checked
against the firmware's own C code (`conformance/`), so what the editor shows is what the device
will do.

## Operating Context

- Card workflow today: take the SD card out, edit it in the browser, put it back, power the MD-7
  on. The device only reads the kit and slots at boot.
- Released firmware is MIDI output-only (notes, CC1 velocity mirror, CC123), with no SysEx, MIDI
  input or USB storage. MIDI input and Device Inquiry are on firmware `main`, unreleased. The
  editor asks for SysEx access on connect, for the planned editing and sync protocol. Live editing of sounds, patches and settings waits on firmware
  (upstream request: moriarty486/md7_sound_engine_amy#1).
- An emulator mode (virtual MD-7 plus a demo card) stands in for hardware, for development and
  for trying the editor without a device.

## Capabilities and Constraints

- Chromium browsers first (File System Access API for the card). Firefox gets a notice; its
  fallback is deferred.
- Client-only: everything stays in the browser. The sample library lives in IndexedDB plus OPFS.
- Factory patches are read-only data: the firmware has no way to load edited or user patches.
- Sound, Effects and Settings screens are shown but disabled until the firmware supports them.
- All user-facing text goes through i18n (`en-GB` is complete).

## Brand Commitments

- Name: "MD-7 Editor".
- Unofficial and independent. The owner chose not to show a not-affiliated line in the footer. It
  never uses the Mach Devices logo, wordmark or product photos, and never presents itself as
  theirs.
- Footer project links: the GitHub repository (github.com/benny-sparra/md7-editor), its new-issue
  page and its privacy page.

## Evidence on Hand

- Firmware reference notes in `docs/reference/`, the v1 spec in `docs/v1-spec.md`.
- No testimonials, user counts, press or endorsements exist; don't invent any.

## Product Principles

1. Never surprise the card: show exactly what the device will read, and never write anything the
   firmware would drop or misread.
2. Be honest about limits: say what needs a firmware update instead of faking it.
3. Work without hardware: everything can be tried in the emulator.
4. Local first: the user's samples and cards never leave their machine.
