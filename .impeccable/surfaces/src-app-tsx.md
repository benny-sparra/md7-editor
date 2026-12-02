---
version: 1
slug: 'src-app-tsx'
primary_target: 'src/App.tsx'
related_targets: ['src/components']
---

## Scope

The whole editor app shell and its screens (Operate mode): header, nav, footer, Card, Samples, Kit, Patches, Monitor, gated screens, the floating virtual MD-7 and the MIDI log modal.

## Audience and task

MD-7 owners at a desk with the SD card in a reader: load and organise samples, set up the 13-key kit, check and save the card, browse patches, watch MIDI.

## Direction contract

THESIS: The editor is the MD-7's desk companion: a dark graphite workspace trimmed in the device's own machined aluminium, where the device itself appears as the instrument you work on. It refuses the generic black dashboard with one teal accent.

OWN-WORLD: Graphite ground (#16181a family, never pure black), brushed-aluminium chrome for the header, nav rail, panel heads and buttons (cool silver gradients with a fine horizontal grain, a bright top edge and a soft drop shadow), soft white key-cap surfaces, dark smoked-glass accidentals, the device's colour-screen teal (#4a8e7c → #6fd0b6 glow) as the single accent for selection, playing and focus. Zilla Slab for headings, the system sans for UI text, tabular mono only for numbers, paths and bytes. Square-ish 2–4px radii like machined edges.

STORY: The owner sees the card's state at a glance, finds every slot and key where the device has it, hears any sample with one click, and trusts that Save writes exactly what the MD-7 will boot.

FIRST VIEWPORT: Aluminium header bar (name, emulator and MIDI state, card name, unsaved badge, Save), aluminium nav rail left, graphite work area with the current screen; a footer with the local-only note, MIDI log button and project links. The virtual MD-7 floats as a draggable silver device window over the work area.

FORM: Standard web app shell (header, side nav, tabs, tables, dialog); signature move: the MD-7 rendered as a machined object (silver body, two disc knobs, three buttons, smoked accidentals with a small screen, white key caps) used as the virtual device and as the Kit editor's key bed. seed: none (unavailable)

FINISH: unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance
