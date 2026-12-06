import type { Dx7Voice } from '../dx7'
import { LIBRARY_FIT_CODES, type LibraryFitCode } from './types'

/** Transpose 24 is C3: the voice plays at the pitch of the key. */
const NO_TRANSPOSE = 24

/**
 * The settings a voice uses that the MD-7's engine ignores, in `LIBRARY_FIT_CODES` order; empty
 * when the MD-7 plays it as written. A setting counts when it differs from the neutral value
 * docs/reference/08-factory-patches.md §2.2 counts against:
 *
 * - `level-scaling`: an operator with a left or right keyboard level scaling depth (the curves and
 *   break point do nothing at depth 0)
 * - `rate-scaling`: an operator with keyboard rate scaling
 * - `velocity`: an operator with key velocity sensitivity
 * - `lfo-delay`: an LFO delay
 * - `transpose`: a transpose other than C3
 * - `key-sync`: oscillator or LFO key sync switched off. The reference doesn't count these. Every
 *   DX7 patch string in the MD-7's `main/amy/patches.h` gives each operator and the LFO a trigger
 *   phase (`P`), which AMY applies at each note (`main/amy/amy.c:1422`, :1439 in
 *   md7_sound_engine_amy at a169f97). That is a DX7 with both syncs on, as its INIT VOICE has
 *   them, so a voice with either off runs free on a DX7 only.
 */
export function md7Fit(voice: Dx7Voice): LibraryFitCode[] {
  const ops = voice.operators
  const uses: Record<LibraryFitCode, boolean> = {
    'level-scaling': ops.some(
      (op) => op.levelScaling.leftDepth > 0 || op.levelScaling.rightDepth > 0,
    ),
    'rate-scaling': ops.some((op) => op.rateScaling > 0),
    velocity: ops.some((op) => op.velocitySensitivity > 0),
    'lfo-delay': voice.lfo.delay > 0,
    transpose: voice.transpose !== NO_TRANSPOSE,
    'key-sync': !voice.oscillatorSync || !voice.lfo.sync,
  }
  return LIBRARY_FIT_CODES.filter((code) => uses[code])
}
