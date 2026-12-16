# Effects: what's left to build

Status: 2026-12-16. Sound and Settings are live over SysEx ([sysex-sync.md](sysex-sync.md) §6, E6);
Effects still waits on the firmware. It shows every control disabled with a "Needs firmware update"
notice, and the header doesn't link to it, but `/effects` opens it.

## Effects

Needs, in the firmware:

- The sound engine to implement `PARAM_FX_*` (reference doc 04 §5, doc 09 bug 2).
- MIDI messages for them. The proposal suggests CC 91, 93 and 94 for the effect depths (its §5);
  type and feedback have none yet.

## Settings not yet in the firmware

Bluetooth and USB MIDI, MIDI channel, disc feel and feature (parameter page 2) and the per-mode
volumes (page 3) show disabled on Settings until the firmware has those pages.

## Putting the link back

Add `effects` to `LIVE` in `src/components/shell/app-nav.tsx` once it works. The `nav.effects`
string is still in the locale files. Update `e2e/gated.e2e.ts`, which checks that the header
doesn't link to it.
