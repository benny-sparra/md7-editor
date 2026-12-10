/**
 * The AMY string the browser's synth plays for a factory patch. The Juno-106 and DX7 banks are
 * built from their source parameters, or from the user's own version of them; the piano and the
 * AMYboard patch have nothing to edit and are written out here.
 *
 * Those two follow AMY's `src/patches.h`, patches 256 and 257, at the commit the browser's synth is
 * built from (9c739c7; MIT, see THIRD_PARTY_NOTICES.md), with the changes noted below.
 */
import { dx7FactoryVoice, type Dx7Voice } from './dx7'
import { dx7ToAmy } from './dx7-amy'
import type { FactoryPatch } from './factory'
import { junoFactoryPatch, type JunoPatch } from './juno'
import { junoToAmy } from './juno-amy'

/**
 * "dpwe piano": osc 0 plays interpolated partials (wave 11) on the 24 oscs after it. Two changes:
 * `v24w20Z` names the last of those, so that a voice of a user patch is 25 oscs long (AMY counts
 * them from the string), and the amp is 0.25, the level the MD-7 trims it to (ref 08).
 */
const PIANO = 'k0Zv0w11a0.25,0,0,0p0Zv24w20Z'

/**
 * "amyboard default": a pulse and a saw an octave apart through a low-pass filter, with an LFO.
 * Upstream's string goes on to map MIDI controllers to its settings, which nothing here sends.
 */
const AMYBOARD =
  'v0w20F200,1,,,5R0.7A0,1,1000,0.2,100,0B0,1,1000,0.2,1000,0c2L1G4Z' +
  'v2w1a,,0,0c3L1Zv3w2a,,0,0f220L1Zv1w4a,,0f4,0,,,,,0A0,1.0,10000,0Z' +
  'x0,0,0k0,,0.5,0.5Z'

/** The user's own version of a patch, if they have one. */
export interface PatchEdits {
  juno?: JunoPatch | null
  dx7?: Dx7Voice | null
}

export function factoryPatchWire(
  { index, bank }: Pick<FactoryPatch, 'index' | 'bank'>,
  edits: PatchEdits = {},
): string {
  switch (bank) {
    case 'juno106':
      return junoToAmy(edits.juno ?? junoFactoryPatch(index))
    case 'dx7':
      return dx7ToAmy(edits.dx7 ?? dx7FactoryVoice(index))
    case 'piano':
      return PIANO
    case 'amyboard':
      return AMYBOARD
  }
}

/** Why a patch would make no sound: no oscillator is on, or the VCA level is at zero. */
export type SilentPatch = 'noSource' | 'noLevel'

/**
 * Nine factory Juno-106 patches play as silence in AMY: its filter doesn't whistle by itself as
 * the Juno's does, so a patch with every oscillator off has nothing to hear, and it takes a VCA
 * level of zero literally. An edit can fix either.
 */
export function silentPatch(
  { index, bank }: Pick<FactoryPatch, 'index' | 'bank'>,
  edits: PatchEdits = {},
): SilentPatch | null {
  if (bank !== 'juno106') return null
  const { pulse, saw, dcoSub, dcoNoise, vcaLevel } = edits.juno ?? junoFactoryPatch(index)
  if (!pulse && !saw && dcoSub === 0 && dcoNoise === 0) return 'noSource'
  return vcaLevel === 0 ? 'noLevel' : null
}
