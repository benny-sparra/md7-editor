/**
 * Unpacked DX7 voices (VCED, 156 bytes), the source of factory patches 128–255 (ref 08 §2). AMY's
 * `fm.py` turns a voice into the firmware's patch string; this module only reads and writes bytes.
 *
 * The MD-7's engine ignores some of these parameters: keyboard level and rate scaling, velocity
 * sensitivity, LFO delay, transpose, oscillator sync and LFO sync (ref 08 §2.2).
 */
import { DX7_SOURCES } from './factory-sources'
import { fromHex, toHex } from './hex'

const DX7_BYTES = 156
const OPERATOR_BYTES = 21
const GLOBAL = 6 * OPERATOR_BYTES
const FIRST_PATCH = 128
/** VCED byte 155, the operator on/off mask. All six on in every factory voice. */
const ALL_OPERATORS_ON = 0x3f

/** The highest value of each of an operator's bytes, and of the bytes after the six operators. */
// prettier-ignore
const OPERATOR_MAX = [
  99, 99, 99, 99, 99, 99, 99, 99, // envelope rates and levels
  99, 99, 99, 3, 3, // level scaling: break point, depths, curves
  7, 3, 7, 99, // rate scaling, amp mod and velocity sensitivity, output level
  1, 31, 99, 14, // mode, coarse, fine, detune
]
// prettier-ignore
const GLOBAL_MAX = [
  99, 99, 99, 99, 99, 99, 99, 99, // pitch envelope
  31, 7, 1, // algorithm, feedback, oscillator sync
  99, 99, 99, 99, 1, 5, 7, // LFO speed, delay, depths, sync, wave, pitch mod sensitivity
  48, // transpose
  ...Array.from({ length: 10 }, () => 127), // name
  ALL_OPERATORS_ON,
]
const BYTE_MAX = [...Array.from({ length: 6 }, () => OPERATOR_MAX).flat(), ...GLOBAL_MAX]

/** Four rates then four levels, each 0..99. */
export interface Dx7Envelope {
  readonly rates: readonly [number, number, number, number]
  readonly levels: readonly [number, number, number, number]
}

export interface Dx7Operator {
  readonly envelope: Dx7Envelope
  /** Keyboard level scaling. Break point 0..99 (39 is C3); depths 0..99; curves 0..3. */
  readonly levelScaling: {
    readonly breakPoint: number
    readonly leftDepth: number
    readonly rightDepth: number
    readonly leftCurve: number
    readonly rightCurve: number
  }
  /** Keyboard rate scaling, 0..7. */
  readonly rateScaling: number
  /** 0..3. */
  readonly ampModSensitivity: number
  /** Key velocity sensitivity, 0..7. */
  readonly velocitySensitivity: number
  /** 0..99. */
  readonly outputLevel: number
  readonly mode: 'ratio' | 'fixed'
  /** 0..31. */
  readonly coarse: number
  /** 0..99. */
  readonly fine: number
  /** 0..14, 7 is centre. */
  readonly detune: number
}

export interface Dx7Voice {
  /** Up to 10 ASCII characters, with the padding the voice was stored with. */
  readonly name: string
  /** Operators 1 to 6. The bytes store them in the opposite order. */
  readonly operators: readonly Dx7Operator[]
  readonly pitchEnvelope: Dx7Envelope
  /** 1..32. */
  readonly algorithm: number
  /** 0..7. */
  readonly feedback: number
  readonly oscillatorSync: boolean
  readonly lfo: {
    /** 0..99. */
    readonly speed: number
    /** 0..99. */
    readonly delay: number
    /** 0..99. */
    readonly pitchModDepth: number
    /** 0..99. */
    readonly ampModDepth: number
    readonly sync: boolean
    /** 0 triangle, 1 saw down, 2 saw up, 3 square, 4 sine, 5 sample and hold. */
    readonly wave: number
    /** 0..7. */
    readonly pitchModSensitivity: number
  }
  /** 0..48, 24 is C3 (no transposition). */
  readonly transpose: number
}

function envelope(bytes: ArrayLike<number>, at: number): Dx7Envelope {
  const four = (from: number) =>
    [bytes[from], bytes[from + 1], bytes[from + 2], bytes[from + 3]] as const
  return { rates: four(at), levels: four(at + 4) }
}

function decodeOperator(bytes: ArrayLike<number>, at: number): Dx7Operator {
  const b = (offset: number) => bytes[at + offset]
  return {
    envelope: envelope(bytes, at),
    levelScaling: {
      breakPoint: b(8),
      leftDepth: b(9),
      rightDepth: b(10),
      leftCurve: b(11),
      rightCurve: b(12),
    },
    rateScaling: b(13),
    ampModSensitivity: b(14),
    velocitySensitivity: b(15),
    outputLevel: b(16),
    mode: b(17) === 1 ? 'fixed' : 'ratio',
    coarse: b(18),
    fine: b(19),
    detune: b(20),
  }
}

/** Reads one unpacked 156-byte DX7 voice. */
export function decodeDx7(bytes: ArrayLike<number>): Dx7Voice {
  if (bytes.length !== DX7_BYTES) throw new RangeError(`a DX7 voice is ${DX7_BYTES} bytes`)
  const g = (offset: number) => bytes[GLOBAL + offset]
  // Stored operator 6 first.
  const operators = Array.from({ length: 6 }, (_, i) =>
    decodeOperator(bytes, (5 - i) * OPERATOR_BYTES),
  )
  return {
    name: String.fromCharCode(...Array.from({ length: 10 }, (_, i) => g(19 + i))),
    operators,
    pitchEnvelope: envelope(bytes, GLOBAL),
    algorithm: g(8) + 1,
    feedback: g(9),
    oscillatorSync: g(10) === 1,
    lfo: {
      speed: g(11),
      delay: g(12),
      pitchModDepth: g(13),
      ampModDepth: g(14),
      sync: g(15) === 1,
      wave: g(16),
      pitchModSensitivity: g(17),
    },
    transpose: g(18),
  }
}

/** Writes a voice back to 156 bytes, with every operator switched on. */
export function encodeDx7(voice: Dx7Voice): Uint8Array {
  const bytes = new Uint8Array(DX7_BYTES)
  const putEnvelope = (at: number, env: Dx7Envelope) => bytes.set([...env.rates, ...env.levels], at)
  voice.operators.forEach((op, i) => {
    const at = (5 - i) * OPERATOR_BYTES
    putEnvelope(at, op.envelope)
    const s = op.levelScaling
    bytes.set(
      [
        s.breakPoint,
        s.leftDepth,
        s.rightDepth,
        s.leftCurve,
        s.rightCurve,
        op.rateScaling,
        op.ampModSensitivity,
        op.velocitySensitivity,
        op.outputLevel,
        op.mode === 'fixed' ? 1 : 0,
        op.coarse,
        op.fine,
        op.detune,
      ],
      at + 8,
    )
  })
  putEnvelope(GLOBAL, voice.pitchEnvelope)
  const { lfo } = voice
  bytes.set(
    [
      voice.algorithm - 1,
      voice.feedback,
      voice.oscillatorSync ? 1 : 0,
      lfo.speed,
      lfo.delay,
      lfo.pitchModDepth,
      lfo.ampModDepth,
      lfo.sync ? 1 : 0,
      lfo.wave,
      lfo.pitchModSensitivity,
      voice.transpose,
    ],
    GLOBAL + 8,
  )
  const name = voice.name.padEnd(10, ' ').slice(0, 10)
  bytes.set(
    Array.from(name, (c) => c.charCodeAt(0) & 0x7f),
    GLOBAL + 19,
  )
  bytes[DX7_BYTES - 1] = ALL_OPERATORS_ON
  return bytes
}

/** The voice's 156 bytes in hex, the way the workspace keeps an edited one. */
export function dx7ToHex(voice: Dx7Voice): string {
  return toHex(encodeDx7(voice))
}

/** Reads hex written by `dx7ToHex`, or null when it isn't a voice with every value in range. */
export function dx7FromHex(hex: string): Dx7Voice | null {
  if (hex.length !== DX7_BYTES * 2 || !/^[0-9a-f]*$/i.test(hex)) return null
  const bytes = fromHex(hex)
  return bytes.every((byte, i) => byte <= BYTE_MAX[i]) ? decodeDx7(bytes) : null
}

/**
 * `voice` with every value brought into the DX7's range. Some library voices hold values beyond
 * it, which `dx7FromHex` wouldn't read back.
 */
export function clampDx7(voice: Dx7Voice): Dx7Voice {
  return decodeDx7(encodeDx7(voice).map((byte, i) => Math.min(byte, BYTE_MAX[i])))
}

/** The source voice of factory patch 128–255. */
export function dx7FactoryVoice(index: number): Dx7Voice {
  const hex = DX7_SOURCES[index - FIRST_PATCH]
  if (hex === undefined) throw new RangeError(`patch ${index} is not in the DX7 bank (128–255)`)
  return decodeDx7(fromHex(hex))
}
