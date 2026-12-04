/**
 * Juno-106 tone data to the AMY wire string the MD-7 keeps for patches 0–127 (ref 08 §1.2).
 *
 * A port of `JunoPatch.init_AMY` in AMY's `amy/juno.py` (MIT, see THIRD_PARTY_NOTICES.md) as it
 * built the MD-7's table: no `_PATCH_GAIN_MODS` loudness trims and a 440 Hz DCO base (ref 08 §1.3).
 * Every number is formatted the way Python's `%` operator formats it, so the strings match
 * upstream's byte for byte.
 */
import type { JunoPatch } from './juno'

/** The DCO's 8′ pitch, AMY's `ZERO_LOGFREQ_IN_HZ` in the MD-7's vendored engine. */
const BASE_HZ = 440
const BASE_FOR_RANGE = { 16: BASE_HZ / 2, 8: BASE_HZ, 4: BASE_HZ * 2 } as const
/** Bus EQ low, mid, high (dB) standing in for the HPF switch. */
const HPF_EQ = ['7,-3,-3', '0,0,0', '-8,0,0', '-15,8,8'] as const
/** Chorus level, max delay, LFO frequency, depth. Global, like the EQ. */
const CHORUS = { off: '0', I: '1,,0.5,0.5', II: '1,,0.83,0.5' } as const
/** AMY filter types: LPF (12 dB/oct) and LPF24. */
const FILTER_LPF = 1
const FILTER_LPF24 = 4

/**
 * The whole and fraction digits of |x|'s exact binary value, which needs up to ~60 decimals here.
 * ES2018 raised `toFixed`'s limit from 20 to 100; the lint rule still checks the old one.
 */
const exactDigits = (x: number) =>
  // oxlint-disable-next-line number-arg-out-of-range
  Math.abs(x).toFixed(100).split('.') as [string, string]

/**
 * Python's `'%.Nf' % x`: the double's exact value rounded to `places` decimals, ties to even, and
 * the sign kept on negative zero.
 */
function fixed(x: number, places: number): string {
  const negative = x < 0 || Object.is(x, -0)
  const [whole, fraction] = exactDigits(x)
  const rest = fraction.slice(places)
  const half = '5'.padEnd(rest.length, '0')
  let digits = BigInt(whole + fraction.slice(0, places))
  if (rest > half || (rest === half && digits % 2n === 1n)) digits += 1n
  const text = digits.toString().padStart(places + 1, '0')
  const point = text.length - places
  return (negative ? '-' : '') + text.slice(0, point) + (places ? '.' + text.slice(point) : '')
}

const stripZeros = (text: string) =>
  text.includes('.') ? text.replace(/0+$/, '').replace(/\.$/, '') : text

/** `float('%.3f' % x)` */
const round3 = (x: number) => Number(fixed(x, 3))

/** `amy.trunc`: at most 6 decimals, trailing zeros dropped. */
const trunc = (x: number) => stripZeros(fixed(x, 6))

/** Python's `'%d' % x` for a float. */
const int = (x: number) => String(Math.trunc(x))

/**
 * `juno.ffmt`: `'%.5g' % float('%.3f' % x)`. Every value here is below 1e5, where `%g` is plain
 * notation, so AMY's `trunc` on the way to the wire leaves the text unchanged.
 */
function ffmt(x: number): string {
  const value = round3(x)
  if (value === 0) return fixed(value, 0)
  const [whole, fraction] = exactDigits(value)
  const exponent = whole === '0' ? -(fraction.search(/[1-9]/) + 1) : whole.length - 1
  return stripZeros(fixed(value, Math.max(0, 4 - exponent)))
}

const level = (byte: number) => byte / 127

/** Builds the patch's AMY messages: osc set-up, then LFO, DCO, VCF, VCA and the global effects. */
export function junoToAmy(patch: JunoPatch): string {
  const lfoRate = level(patch.lfoRate)
  const lfoDelay = level(patch.lfoDelay)
  const dcoLfo = level(patch.dcoLfo)
  const dcoPwm = level(patch.dcoPwm)
  const vcfKbd = level(patch.vcfKbd)
  const envAttack = level(patch.envAttack)
  const envDecay = level(patch.envDecay)
  const envRelease = level(patch.envRelease)
  const gate = patch.vcaMode === 'gate'

  // Osc 0 carries the VCF and VCA, 1 is the LFO, then pulse, saw, sub and noise in a chain.
  const setup =
    'v1w4a1,,0,1Z' +
    `v0w20c2L1G${patch.lowPass12 ? FILTER_LPF : FILTER_LPF24}Z` +
    'v2w1c3L1Zv3w3c4L1Zv4w1c5L1Zv5w5L1Z'

  const lfoHz = round3(0.6 * 2 ** (0.04 * lfoRate * 127) - 0.1)
  const lfoDelayMs = round3(18 * 2 ** (0.066 * lfoDelay * 127) - 13)
  const lfo = `v1f${trunc(lfoHz)}A${int(lfoDelayMs)},1.0,10000,0Z`

  const base = BASE_FOR_RANGE[patch.range]
  const pitch = (hz: number) => `f${ffmt(hz)},1,,,,${ffmt(0.03 * dcoLfo)},1`
  const manualDuty = patch.pwmSource === 'manual' ? dcoPwm : 0
  const lfoDuty = patch.pwmSource === 'manual' ? 0 : dcoPwm
  const amp = (value: number) => `a${ffmt(value)},,0,0`
  const dco =
    `v2${amp(patch.pulse ? 1 : 0)}${pitch(base)}` +
    `d${ffmt(0.5 + 0.5 * manualDuty)},,,,,${ffmt(0.5 * lfoDuty)}m0Z` +
    `v3${amp(patch.saw ? 1 : 0)}${pitch(base)}m0Z` +
    `v4${amp(level(patch.dcoSub))}${pitch(base / 2)}m0Z` +
    `v5${amp(level(patch.dcoNoise))}Z`

  // Key follow is referenced to A4 in AMY but C4 on the Juno, nine semitones lower.
  const cutoff = round3(13 * 2 ** (0.0938 * level(patch.vcfFreq) * 127)) * 2 ** (0.75 * vcfKbd)
  const envDepth = 11 * (patch.vcfEnvPolarity === 'negative' ? -1 : 1) * level(patch.vcfEnv)
  const resonance = round3(0.7 * 2 ** (4 * level(patch.vcfRes)))
  const vcf =
    `v0F${ffmt(cutoff)},${ffmt(vcfKbd)},,${ffmt(gate ? 0 : envDepth)},${ffmt(gate ? envDepth : 0)},` +
    `${ffmt(1.25 * level(patch.vcfLfo))}R${trunc(resonance)}Z`

  const adsr =
    `${int(6 + 8 * envAttack * 127)},1,${int(80 * 2 ** (0.085 * envDecay * 127) - 80)},` +
    `${ffmt(level(patch.envSustain))},${int(70 * 2 ** (0.066 * envRelease * 127) - 70)},0`
  // With the gate on, the VCA opens fully while a key is held and the ADSR moves only the VCF.
  const vca =
    `v0a${ffmt(level(patch.vcaLevel))},,1,1,0` + (gate ? `A0,1,0,1,0,0B${adsr}Z` : `A${adsr}Z`)

  const effects = `x${HPF_EQ[patch.hpf]}k${CHORUS[patch.chorus]}Z`

  return setup + lfo + dco + vcf + vca + effects
}
