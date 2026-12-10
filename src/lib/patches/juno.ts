/**
 * Juno-106 tone data, the source of factory patches 0–127 (ref 08 §1). AMY's `juno.py` turns these
 * 18 bytes into the firmware's patch strings; this module only reads and writes the bytes.
 */
import { JUNO_SOURCES } from './factory-sources'
import { fromHex } from './hex'

/** The 16 sliders, in tone-data byte order. Each is 0..127. */
export const JUNO_SLIDERS = [
  'lfoRate',
  'lfoDelay',
  'dcoLfo',
  'dcoPwm',
  'dcoNoise',
  'vcfFreq',
  'vcfRes',
  'vcfEnv',
  'vcfLfo',
  'vcfKbd',
  'vcaLevel',
  'envAttack',
  'envDecay',
  'envSustain',
  'envRelease',
  'dcoSub',
] as const
type JunoSlider = (typeof JUNO_SLIDERS)[number]

const JUNO_BYTES = 18
const RANGES = [16, 8, 4] as const
/** Byte 16 bits 5–6 hold "chorus off" and "chorus I, not II" (`juno.py`). */
const CHORUS_FROM_BITS = ['II', 'off', 'I', 'off'] as const
const CHORUS_TO_BITS = { off: 1, I: 2, II: 0 } as const

export type JunoPatch = Readonly<Record<JunoSlider, number>> & {
  /** DCO footage. */
  readonly range: (typeof RANGES)[number]
  readonly pulse: boolean
  readonly saw: boolean
  readonly chorus: 'off' | 'I' | 'II'
  readonly pwmSource: 'lfo' | 'manual'
  readonly vcfEnvPolarity: 'positive' | 'negative'
  /** The VCA follows the envelope, or opens fully while a key is held. */
  readonly vcaMode: 'env' | 'gate'
  /** The HPF switch position. 0 is AMY's bass boost, 1 flat, 2 and 3 cut more low end. */
  readonly hpf: 0 | 1 | 2 | 3
  /** AMY's extension bit for the cheaper 12 dB/oct low-pass. Off in every factory patch. */
  readonly lowPass12: boolean
}

/** Reads 18 bytes of Juno-106 tone data. */
export function decodeJuno(bytes: ArrayLike<number>): JunoPatch {
  if (bytes.length !== JUNO_BYTES) throw new RangeError(`Juno tone data is ${JUNO_BYTES} bytes`)
  const sliders = Object.fromEntries(JUNO_SLIDERS.map((name, i) => [name, bytes[i]])) as Record<
    JunoSlider,
    number
  >
  const switches1 = bytes[16]
  const switches2 = bytes[17]
  const range = RANGES.find((_, i) => switches1 & (1 << i))
  if (range === undefined) throw new RangeError('Juno tone data selects no DCO range')
  return {
    ...sliders,
    range,
    pulse: (switches1 & 8) !== 0,
    saw: (switches1 & 16) !== 0,
    chorus: CHORUS_FROM_BITS[(switches1 >> 5) & 3],
    pwmSource: switches2 & 1 ? 'manual' : 'lfo',
    vcfEnvPolarity: switches2 & 2 ? 'negative' : 'positive',
    vcaMode: switches2 & 4 ? 'gate' : 'env',
    hpf: (3 - ((switches2 >> 3) & 3)) as JunoPatch['hpf'],
    lowPass12: (switches2 & 32) !== 0,
  }
}

/** Writes a patch back to 18 bytes of tone data. */
export function encodeJuno(patch: JunoPatch): Uint8Array {
  const bytes = new Uint8Array(JUNO_BYTES)
  JUNO_SLIDERS.forEach((name, i) => (bytes[i] = patch[name]))
  bytes[16] =
    (1 << RANGES.indexOf(patch.range)) |
    (patch.pulse ? 8 : 0) |
    (patch.saw ? 16 : 0) |
    (CHORUS_TO_BITS[patch.chorus] << 5)
  bytes[17] =
    (patch.pwmSource === 'manual' ? 1 : 0) |
    (patch.vcfEnvPolarity === 'negative' ? 2 : 0) |
    (patch.vcaMode === 'gate' ? 4 : 0) |
    ((3 - patch.hpf) << 3) |
    (patch.lowPass12 ? 32 : 0)
  return bytes
}

/** The patch's tone data in hex, the way the workspace keeps an edited one. */
export function junoToHex(patch: JunoPatch): string {
  return Array.from(encodeJuno(patch), (byte) => byte.toString(16).padStart(2, '0')).join('')
}

/** Reads hex written by `junoToHex`, or null when it isn't a patch. */
export function junoFromHex(hex: string): JunoPatch | null {
  if (!new RegExp(`^[0-9a-f]{${JUNO_BYTES * 2}}$`, 'i').test(hex)) return null
  const bytes = fromHex(hex)
  if (bytes.subarray(0, JUNO_SLIDERS.length).some((value) => value > 127)) return null
  try {
    return decodeJuno(bytes)
  } catch {
    return null
  }
}

/** The source of factory patch 0–127. */
export function junoFactoryPatch(index: number): JunoPatch {
  const hex = JUNO_SOURCES[index]
  if (hex === undefined) throw new RangeError(`patch ${index} is not in the Juno bank (0–127)`)
  return decodeJuno(fromHex(hex))
}
