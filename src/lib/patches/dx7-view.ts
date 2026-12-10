/**
 * A DX7 voice as the patch panel shows it: the algorithm and its routing, each operator's role,
 * output, frequency and envelope, the LFO and the pitch envelope. The parameters the MD-7's
 * engine never reads (ref 08 §2.2) are kept apart, so the panel can say so.
 */
import { dx7Routing, type Dx7Routing } from './dx7-algorithms'
import type { Dx7Voice } from './dx7'

type Four = readonly [number, number, number, number]

export interface Dx7EnvelopeView {
  /** 0..99, higher is faster. */
  readonly rates: Four
  /** 0..99. For the pitch envelope, 50 leaves the pitch unchanged. */
  readonly levels: Four
}

export type Dx7Frequency =
  | { readonly mode: 'ratio'; readonly ratio: number }
  | { readonly mode: 'fixed'; readonly hz: number }

/** The keyboard level scaling curves, in VCED order. */
const DX7_CURVES = ['minusLinear', 'minusExp', 'plusExp', 'plusLinear'] as const

export interface Dx7OperatorView {
  /** 1 to 6. */
  readonly id: number
  readonly role: 'carrier' | 'modulator'
  /** 0..99. */
  readonly output: number
  readonly frequency: Dx7Frequency
  /** −7..+7. */
  readonly detune: number
  /** 0..3. */
  readonly ampModSensitivity: number
  readonly envelope: Dx7EnvelopeView
  /** Stored in the voice; the MD-7 plays without them. */
  readonly unused: {
    readonly velocitySensitivity: number
    readonly rateScaling: number
    /** The break point's note, such as C3. */
    readonly breakPoint: string
    readonly leftDepth: number
    readonly rightDepth: number
    readonly leftCurve: (typeof DX7_CURVES)[number]
    readonly rightCurve: (typeof DX7_CURVES)[number]
  }
}

/** The LFO waves, in VCED order. */
export const DX7_LFO_WAVES = [
  'triangle',
  'sawDown',
  'sawUp',
  'square',
  'sine',
  'sampleHold',
] as const

export interface Dx7PanelView {
  /** 1 to 32. */
  readonly algorithm: number
  readonly routing: Dx7Routing
  /** 0..7. */
  readonly feedback: number
  /** Operators 1 to 6. */
  readonly operators: readonly Dx7OperatorView[]
  readonly lfo: {
    readonly wave: (typeof DX7_LFO_WAVES)[number]
    /** 0..99. */
    readonly speed: number
    /** 0..99. */
    readonly pitchModDepth: number
    /** 0..99. */
    readonly ampModDepth: number
    /** 0..7. */
    readonly pitchModSensitivity: number
  }
  readonly pitchEnvelope: Dx7EnvelopeView
  /** Stored in the voice; the MD-7 plays without them. */
  readonly unused: {
    readonly lfoDelay: number
    readonly lfoSync: boolean
    readonly oscillatorSync: boolean
    /** Semitones from C3, −24..+24. */
    readonly transpose: number
  }
}

/** The frequency an operator plays: coarse 0 is a ratio of 0.5; fixed mode is 1 Hz to ~9.8 kHz. */
export function dx7Frequency(mode: 'ratio' | 'fixed', coarse: number, fine: number): Dx7Frequency {
  return mode === 'fixed'
    ? { mode, hz: 10 ** ((coarse & 3) + fine / 100) }
    : { mode, ratio: (coarse === 0 ? 0.5 : coarse) * (1 + fine / 100) }
}

const NOTES = ['C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'A♯', 'B'] as const

/** A level-scaling break point (0 is A−1, 39 is C3) as Yamaha names the note. */
export function dx7BreakPointNote(breakPoint: number): string {
  const midi = breakPoint + 21
  return `${NOTES[midi % 12]}${Math.floor(midi / 12) - 2}`
}

const four = (values: readonly number[]) => [values[0], values[1], values[2], values[3]] as const

export function dx7Panel(voice: Dx7Voice): Dx7PanelView {
  const routing = dx7Routing(voice.algorithm)
  return {
    algorithm: voice.algorithm,
    routing,
    feedback: voice.feedback,
    operators: voice.operators.map((op, index) => ({
      id: index + 1,
      role: routing.carriers.includes(index + 1) ? 'carrier' : 'modulator',
      output: op.outputLevel,
      frequency: dx7Frequency(op.mode, op.coarse, op.fine),
      detune: op.detune - 7,
      ampModSensitivity: op.ampModSensitivity,
      envelope: { rates: four(op.envelope.rates), levels: four(op.envelope.levels) },
      unused: {
        velocitySensitivity: op.velocitySensitivity,
        rateScaling: op.rateScaling,
        breakPoint: dx7BreakPointNote(op.levelScaling.breakPoint),
        leftDepth: op.levelScaling.leftDepth,
        rightDepth: op.levelScaling.rightDepth,
        leftCurve: DX7_CURVES[op.levelScaling.leftCurve & 3],
        rightCurve: DX7_CURVES[op.levelScaling.rightCurve & 3],
      },
    })),
    lfo: {
      wave: DX7_LFO_WAVES[Math.min(voice.lfo.wave, DX7_LFO_WAVES.length - 1)],
      speed: voice.lfo.speed,
      pitchModDepth: voice.lfo.pitchModDepth,
      ampModDepth: voice.lfo.ampModDepth,
      pitchModSensitivity: voice.lfo.pitchModSensitivity,
    },
    pitchEnvelope: {
      rates: four(voice.pitchEnvelope.rates),
      levels: four(voice.pitchEnvelope.levels),
    },
    unused: {
      lfoDelay: voice.lfo.delay,
      lfoSync: voice.lfo.sync,
      oscillatorSync: voice.oscillatorSync,
      transpose: voice.transpose - 24,
    },
  }
}

/*
  Envelope traces, drawn as the FM1 Editor & Librarian draws them: four slots across a 400 × 180
  drawing, each point further right the slower its rate, starting from the release level.
*/
const SLOT_WIDTH = 90
const TOP = 20
const BOTTOM = 156

const slotX = (rate: number, index: number) => 28 + index * SLOT_WIDTH + ((99 - rate) / 99) * 58

const levelY = (level: number) => BOTTOM - (level / 99) * (BOTTOM - TOP)

/** Level 50 is the centre line: the pitch is unchanged there. */
function pitchY(level: number): number {
  const centre = (TOP + BOTTOM) / 2
  return level >= 50
    ? centre - ((level - 50) / 49) * (centre - TOP)
    : centre + ((50 - level) / 50) * (BOTTOM - centre)
}

const clamp99 = (value: number) => Math.min(99, Math.max(0, Math.round(value)))

/** Where the trace's four corners fall in its view box, one for each rate and level. */
export function dx7EnvelopePoints({ rates, levels }: Dx7EnvelopeView, pitch = false) {
  const y = pitch ? pitchY : levelY
  return rates.map((rate, index) => ({ x: slotX(rate, index), y: y(levels[index]) }))
}

/** The rate and level of a corner dragged to (`x`, `y`) in the view box. */
export function dx7EnvelopeAt(point: number, x: number, y: number, pitch = false) {
  const centre = (TOP + BOTTOM) / 2
  const level = !pitch
    ? ((BOTTOM - y) / (BOTTOM - TOP)) * 99
    : y <= centre
      ? 50 + ((centre - y) / (centre - TOP)) * 49
      : 50 - ((y - centre) / (BOTTOM - centre)) * 50
  return { rate: clamp99(99 - ((x - slotX(99, point)) / 58) * 99), level: clamp99(level) }
}

/** The path of an envelope trace in a `0 0 400 180` view box. */
export function dx7EnvelopePath({ rates, levels }: Dx7EnvelopeView, pitch = false): string {
  const y = pitch ? pitchY : levelY
  return [
    `M 8 ${y(levels[3])}`,
    ...rates.map((rate, index) => `L ${slotX(rate, index)} ${y(levels[index])}`),
  ].join(' ')
}
