/**
 * A decoded DX7 voice to the AMY wire string the MD-7 keeps for patches 128–255 (ref 08 §2.2).
 *
 * A port of `AMYPatch.from_dx7` and `send_to_AMY` in AMY's `amy/fm.py` (MIT, see
 * THIRD_PARTY_NOTICES.md) as it stood when the MD-7's table was built: the file introduced by
 * shorepine/amy commit b695f8e and unchanged up to 9cdf615 (the parent of 94a9fcf, which added
 * `dx7_scale`). That version has no keyboard level or rate scaling, velocity sensitivity or LFO
 * delay, and ignores transpose and both sync flags, so those never reach the string. Eight oscs per
 * voice: 0 the algorithm (pitch EG and feedback), 1 the LFO, 2–7 operators 6 to 1.
 *
 * Every number is formatted the way Python's `%` operator formats it (`amy-format.ts`), so the
 * strings match upstream's byte for byte. Fields outside the DX7's ranges are clamped, so a hostile
 * voice still gives a well-formed string.
 */
import { int, trunc } from './amy-format'
import type { Dx7Voice } from './dx7'

/** AMY wave numbers for the DX7's LFO waves: triangle, saw down, saw up, square, sine, S&H. */
const LFO_WAVES = [4, 2, 3, 1, 0, 5] as const
const ALGO_WAVE = 8
const LFO_OSC = 1
const FIRST_OP_OSC = 2

/** A whole number from `value`, held to 0..max; anything that isn't a number becomes 0. */
const clamp = (value: number, max: number, min = 0) =>
  Number.isFinite(value) ? Math.min(max, Math.max(min, Math.trunc(value))) : min

/** `dx7level_to_linear` */
const levelToLinear = (level: number) => 2 ** ((level - 99) / 8)

/** `pitchval_to_ratio`: a 0..99 pitch EG value as a frequency ratio. */
function pitchToRatio(value: number): number {
  const sign = value >= 50 ? 1 : -1
  let semis = Math.abs(value - 50)
  if (semis > 36) semis += ((semis - 34) ** 2 * 93) / 225 - semis + 34
  return 2 ** ((sign * semis) / 32)
}

interface EgOptions {
  readonly dx7Attacks: boolean
  readonly doubleInterval: number
  readonly scale: number
  readonly offset: number
}

const AMP_EG: EgOptions = { dx7Attacks: true, doubleInterval: 6, scale: 0.5, offset: 0.5 }
const PITCH_EG: EgOptions = { dx7Attacks: false, doubleInterval: 20, scale: 11, offset: -6 }

const MIN_LEVEL = 34
const ATTACK_RANGE = 75

/** `calc_loglin_eg_breakpoints` then `eg_to_bp`: five (ms, level) pairs from four rates and levels. */
function egBreakpoints(
  rates: readonly number[],
  levels: readonly number[],
  options: EgOptions,
): string {
  const toLinear = options.dx7Attacks ? levelToLinear : pitchToRatio
  const attackTime = (level: number, tConst: number) =>
    -tConst * Math.log((MIN_LEVEL + ATTACK_RANGE - Math.max(MIN_LEVEL, level)) / ATTACK_RANGE)
  let current = levels[3]
  const pairs: [string, string][] = [['0', trunc(toLinear(current))]]
  for (let segment = 0; segment < 4; segment++) {
    const rate = rates[segment]
    const target = levels[segment]
    let duration: number
    if (options.dx7Attacks && target > current) {
      const tConst = 0.008 * 2 ** ((65 - rate) / 6)
      duration = attackTime(target, tConst) - attackTime(Math.max(current, MIN_LEVEL), tConst)
    } else {
      const direction = target > current ? 1 : -1
      const perSecond =
        direction * (options.offset + options.scale * 2 ** (rate / options.doubleInterval))
      let difference = target - current
      // A release to the level already reached would take no time: fall from 60 levels up instead.
      if (segment === 3 && difference === 0) difference = direction * 60
      duration = difference / perSecond
    }
    pairs.push([int(1000 * duration), trunc(toLinear(target))])
    current = target
  }
  return pairs.map(([time, level]) => `${time},${level}`).join(',')
}

/** `coarse_fine_ratio`: coarse 0 is a ratio of 0.5. */
function ratio(coarse: number, fine: number, detune: number): number {
  const c = coarse & 31
  return (c === 0 ? 0.5 : c) * (1 + (fine + (detune - 7) / 8) / 100)
}

/** `coarse_fine_fixed_hz` */
const fixedHz = (coarse: number, fine: number, detune: number) =>
  10 ** ((coarse & 3) + (fine + (detune - 7) / 8) / 100)

/** `lfo_speed_to_hz`: measured on a TX802. */
function lfoHz(speed: number): number {
  if (speed === 0) return 0.064
  if (speed <= 64) return speed / 6
  if (speed <= 85) return speed - (64 * 5) / 6
  return 31.67 + (speed - 85) * 1.33
}

const levels = (values: readonly number[]) => values.map((v) => clamp(v, 99))

/** Builds the patch's AMY messages: the six operators, then the LFO, then the algorithm osc. */
export function dx7ToAmy(voice: Dx7Voice): string {
  const lfo = voice.lfo
  const ampModDepth = clamp(lfo.ampModDepth, 99)
  const lfoAmpAmount = levelToLinear(ampModDepth)

  // Operator 6 is osc 2, so walk the operators from 6 down to 1.
  let wire = ''
  for (const [i, op] of voice.operators.toReversed().entries()) {
    const eg = egBreakpoints(levels(op.envelope.rates), levels(op.envelope.levels), AMP_EG)
    const amp = `${trunc(2 * levelToLinear(clamp(op.outputLevel, 99)))},0,0,1,0,${trunc(
      clamp(op.ampModSensitivity, 3) > 0 ? lfoAmpAmount : 0,
    )}`
    const coarse = clamp(op.coarse, 31)
    const fine = clamp(op.fine, 99)
    const detune = clamp(op.detune, 14)
    const tuning = op.mode === 'fixed' ? `f${trunc(fixedHz(coarse, fine, detune))}` : ''
    const tail = op.mode === 'fixed' ? '' : `I${trunc(ratio(coarse, fine, detune))}`
    wire += `v${FIRST_OP_OSC + i}a${amp}${tuning}P0.25A${eg}L${LFO_OSC}${tail}Z`
  }

  wire += `v${LFO_OSC}w${LFO_WAVES[clamp(lfo.wave, 5)]}a1f${trunc(lfoHz(clamp(lfo.speed, 99)))}P0.25Z`

  // Pitch-mod range grows about 1.7× per sensitivity step; 0.6 is upstream's by-ear fudge factor.
  const sensitivity = clamp(lfo.pitchModSensitivity, 7)
  const pitchLfoAmp =
    sensitivity === 0 ? 0 : (0.6 * 1.7 ** (sensitivity - 1) * clamp(lfo.pitchModDepth, 99)) / 1188
  const feedback = 0.00125 * 2 ** clamp(voice.feedback, 7)
  const pitchEg = egBreakpoints(
    levels(voice.pitchEnvelope.rates),
    levels(voice.pitchEnvelope.levels),
    PITCH_EG,
  )
  wire +=
    `v0w${ALGO_WAVE}a1,0,1,0,0,0f0,1,0,1,0,${trunc(pitchLfoAmp)}b${trunc(feedback)}` +
    `A${pitchEg}L${LFO_OSC}O2,3,4,5,6,7o${clamp(voice.algorithm, 32, 1)}Z`
  return wire
}
