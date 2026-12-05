# Side slot ideas

Status: ideas, 2026-12-05. The MD-7 has a vertical slot on each side of its body. These are ways
the editor could borrow them. The first one built is the pair of slots either side of the name in
the header (`src/components/shell/app-header.tsx`). The rest are kept here for later.

Whatever we build, the slots stay page-level chrome. They must not become a coloured edge that
marks the selected row or card.

## Level meters (favourite for later)

The left slot lights in segments with incoming MIDI, the right with audition audio, so you can see
the device and the editor talking. Signal orange for MIDI in, the samples tone for audio out.

- Needs a MIDI activity feed from the monitor and a level from the audition player in the shell.
- Decoration: `aria-hidden`. The connection state is already announced in the header.
- Animates only under `motion-safe:`; under reduced motion show a steady lit segment while active.

## Chassis rails

Two recessed slots run down the page gutters, so the whole layout reads as the device body. Hide
them below a breakpoint so they don't take space from content on narrow screens.

## Screen-tone rails

The chassis rails take the active screen's tone (teal on Samples, yellow on Kit, violet on
Patches), through `data-tone` on `<main>`. Quiet wayfinding; pairs well with the chassis rails.

## Pitch-fader scroll indicator

The right slot follows the page scroll, with a fader cap marked by an orange index line. Keep the
native scrollbar and add this beside it: a custom scrollbar breaks OS behaviour and assistive
technology. A CSS scroll-driven animation can move the cap without JavaScript.

## Write progress

While Apply writes the Set to the SD card, both slots fill from the bottom, like the card going
in. They only repeat the real progress, which stays `role="status"` text.
