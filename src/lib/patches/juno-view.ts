/**
 * A Juno-106 patch laid out as the synth's front panel: sections in panel order, each slider with
 * its value in the units the MD-7's engine turns it into (ref 08 §1.2), each switch with its
 * positions. Labels are i18n keys; the UI turns them and the values into text.
 */
import type { ParamDisplay } from '@/lib/params/types'
import type { JunoPatch } from './juno'

/** Sliders are 0..127 in the tone data. */
export const JUNO_SLIDER_MAX = 127

/** LFO rate in Hz: `0.6 × 2^(0.04 × v) − 0.1`. */
export function junoLfoRateHz(v: number): number {
  return 0.6 * 2 ** (0.04 * v) - 0.1
}

/** LFO delay in ms, the ramp of the LFO oscillator's envelope: `18 × 2^(0.066 × v) − 13`. */
export function junoLfoDelayMs(v: number): number {
  return 18 * 2 ** (0.066 * v) - 13
}

/** VCF cutoff in Hz before key follow: `13 × 2^(0.0938 × v)`. */
export function junoCutoffHz(v: number): number {
  return 13 * 2 ** (0.0938 * v)
}

/** VCF resonance as Q: `0.7 × 2^(4v / 127)`. */
export function junoResonanceQ(v: number): number {
  return 0.7 * 2 ** ((4 * v) / JUNO_SLIDER_MAX)
}

/** Envelope attack in ms: `6 + 8v`. */
export function junoAttackMs(v: number): number {
  return 6 + 8 * v
}

/** Envelope decay in ms: `80 × 2^(0.085 × v) − 80`. */
export function junoDecayMs(v: number): number {
  return 80 * 2 ** (0.085 * v) - 80
}

/** Envelope release in ms: `70 × 2^(0.066 × v) − 70`. */
export function junoReleaseMs(v: number): number {
  return 70 * 2 ** (0.066 * v) - 70
}

const round = (value: number, fractionDigits: number) =>
  Math.round(value * 10 ** fractionDigits) / 10 ** fractionDigits

const percent = (v: number): ParamDisplay => ({
  kind: 'number',
  value: Math.round((v * 100) / JUNO_SLIDER_MAX),
  unit: 'percent',
  fractionDigits: 0,
})

const hz = (value: number): ParamDisplay =>
  value < 100
    ? { kind: 'number', value: round(value, 2), unit: 'hz', fractionDigits: 2 }
    : { kind: 'number', value: Math.round(value), unit: 'hz', fractionDigits: 0 }

/** Times under a second in ms, longer ones in seconds. */
const time = (ms: number): ParamDisplay =>
  ms < 1000
    ? { kind: 'number', value: Math.round(ms), unit: 'ms', fractionDigits: 0 }
    : { kind: 'number', value: round(ms / 1000, 1), unit: 'seconds', fractionDigits: 1 }

type SliderName = Exclude<
  keyof JunoPatch,
  | 'range'
  | 'pulse'
  | 'saw'
  | 'chorus'
  | 'pwmSource'
  | 'vcfEnvPolarity'
  | 'vcaMode'
  | 'hpf'
  | 'lowPass12'
>

export interface JunoSliderView {
  readonly kind: 'slider'
  readonly id: SliderName
  readonly labelKey: string
  /** 0..127. */
  readonly raw: number
  readonly display: ParamDisplay
}

export interface JunoSwitchView {
  readonly kind: 'switch'
  readonly id:
    'range' | 'pulse' | 'saw' | 'pwmSource' | 'vcfEnvPolarity' | 'vcaMode' | 'hpf' | 'chorus'
  readonly labelKey: string
  /** i18n keys for the positions, in panel order. */
  readonly options: readonly string[]
  /** Index of the selected position in `options`. */
  readonly position: number
}

type JunoControlView = JunoSliderView | JunoSwitchView

type JunoSectionId = 'lfo' | 'dco' | 'hpf' | 'vcf' | 'vca' | 'env' | 'chorus'

export interface JunoSectionView {
  readonly id: JunoSectionId
  readonly labelKey: string
  readonly controls: readonly JunoControlView[]
}

const KEY = 'patches.juno'
const OPTION = `${KEY}.option`
const OFF_ON = [`${OPTION}.off`, `${OPTION}.on`] as const

/** Switch positions in panel order, with the patch field's value at each. */
const RANGES = [16, 8, 4] as const
const PWM_SOURCES = ['lfo', 'manual'] as const
const POLARITIES = ['positive', 'negative'] as const
const VCA_MODES = ['env', 'gate'] as const
const HPF_POSITIONS = [0, 1, 2, 3] as const
const CHORUS_POSITIONS = ['off', 'I', 'II'] as const
const OFF_ON_VALUES = [false, true] as const

/** The patch field's value at each position of each switch. */
const SWITCH_VALUES: { readonly [Id in JunoSwitchView['id']]: readonly JunoPatch[Id][] } = {
  range: RANGES,
  pulse: OFF_ON_VALUES,
  saw: OFF_ON_VALUES,
  pwmSource: PWM_SOURCES,
  vcfEnvPolarity: POLARITIES,
  vcaMode: VCA_MODES,
  hpf: HPF_POSITIONS,
  chorus: CHORUS_POSITIONS,
}

/** The patch with a switch moved to `position`, an index into the switch's `options`. */
export function setJunoSwitch(
  patch: JunoPatch,
  id: JunoSwitchView['id'],
  position: number,
): JunoPatch {
  const value = SWITCH_VALUES[id][position]
  return value === undefined ? patch : { ...patch, [id]: value }
}

function slider(
  patch: JunoPatch,
  id: SliderName,
  format: (v: number) => ParamDisplay = percent,
): JunoSliderView {
  const raw = patch[id]
  return { kind: 'slider', id, labelKey: `${KEY}.${id}`, raw, display: format(raw) }
}

function choice<T>(
  id: JunoSwitchView['id'],
  positions: readonly T[],
  value: T,
  optionKeys: readonly string[],
): JunoSwitchView {
  return {
    kind: 'switch',
    id,
    labelKey: `${KEY}.${id}`,
    options: optionKeys,
    position: positions.indexOf(value),
  }
}

/**
 * The patch as the Juno-106 panel shows it. `lowPass12`, AMY's extension bit, is left out: no
 * Juno-106 has it and no factory patch sets it (ref 08 §1.1).
 */
export function junoPanel(patch: JunoPatch): readonly JunoSectionView[] {
  return [
    {
      id: 'lfo',
      labelKey: `${KEY}.section.lfo`,
      controls: [
        slider(patch, 'lfoRate', (v) => hz(junoLfoRateHz(v))),
        slider(patch, 'lfoDelay', (v) => time(junoLfoDelayMs(v))),
      ],
    },
    {
      id: 'dco',
      labelKey: `${KEY}.section.dco`,
      controls: [
        choice(
          'range',
          RANGES,
          patch.range,
          RANGES.map((feet) => `${OPTION}.range${feet}`),
        ),
        slider(patch, 'dcoLfo'),
        slider(patch, 'dcoPwm'),
        choice(
          'pwmSource',
          PWM_SOURCES,
          patch.pwmSource,
          PWM_SOURCES.map((source) => `${OPTION}.${source}`),
        ),
        choice('pulse', OFF_ON_VALUES, patch.pulse, OFF_ON),
        choice('saw', OFF_ON_VALUES, patch.saw, OFF_ON),
        slider(patch, 'dcoSub'),
        slider(patch, 'dcoNoise'),
      ],
    },
    {
      id: 'hpf',
      labelKey: `${KEY}.section.hpf`,
      controls: [
        choice(
          'hpf',
          HPF_POSITIONS,
          patch.hpf,
          HPF_POSITIONS.map((position) => `${OPTION}.hpf${position}`),
        ),
      ],
    },
    {
      id: 'vcf',
      labelKey: `${KEY}.section.vcf`,
      controls: [
        slider(patch, 'vcfFreq', (v) => hz(junoCutoffHz(v))),
        slider(patch, 'vcfRes', (v) => ({
          kind: 'number',
          value: round(junoResonanceQ(v), 2),
          unit: 'q',
          fractionDigits: 2,
        })),
        choice(
          'vcfEnvPolarity',
          POLARITIES,
          patch.vcfEnvPolarity,
          POLARITIES.map((polarity) => `${OPTION}.${polarity}`),
        ),
        slider(patch, 'vcfEnv'),
        slider(patch, 'vcfLfo'),
        slider(patch, 'vcfKbd'),
      ],
    },
    {
      id: 'vca',
      labelKey: `${KEY}.section.vca`,
      controls: [
        choice(
          'vcaMode',
          VCA_MODES,
          patch.vcaMode,
          VCA_MODES.map((mode) => `${OPTION}.${mode}`),
        ),
        slider(patch, 'vcaLevel'),
      ],
    },
    {
      id: 'env',
      labelKey: `${KEY}.section.env`,
      controls: [
        slider(patch, 'envAttack', (v) => time(junoAttackMs(v))),
        slider(patch, 'envDecay', (v) => time(junoDecayMs(v))),
        slider(patch, 'envSustain'),
        slider(patch, 'envRelease', (v) => time(junoReleaseMs(v))),
      ],
    },
    {
      id: 'chorus',
      labelKey: `${KEY}.section.chorus`,
      controls: [
        choice(
          'chorus',
          CHORUS_POSITIONS,
          patch.chorus,
          CHORUS_POSITIONS.map((position) => `${OPTION}.chorus${position}`),
        ),
      ],
    },
  ]
}

type JunoEnvelope = Pick<JunoPatch, 'envAttack' | 'envDecay' | 'envSustain' | 'envRelease'>

/* The envelope's drawing, in a 400 × 180 view box: each of its four stages has up to a quarter. */
const ENV_LEFT = 8
const ENV_STAGE = 96
const ENV_TOP = 20
const ENV_BOTTOM = 156

const slider127 = (value: number) => Math.min(JUNO_SLIDER_MAX, Math.max(0, Math.round(value)))

/**
 * The envelope's corners: the attack's peak, where the decay reaches the sustain level, where the
 * sustain ends (it holds for a fixed quarter) and where the release reaches silence. A longer
 * time takes more of its quarter.
 */
export function junoEnvelopePoints({ envAttack, envDecay, envSustain, envRelease }: JunoEnvelope) {
  const span = (value: number) => (value / JUNO_SLIDER_MAX) * ENV_STAGE
  const y = ENV_BOTTOM - (envSustain / JUNO_SLIDER_MAX) * (ENV_BOTTOM - ENV_TOP)
  const peak = { x: ENV_LEFT + span(envAttack), y: ENV_TOP }
  const decayed = { x: peak.x + span(envDecay), y }
  const released = { x: decayed.x + ENV_STAGE, y }
  return [peak, decayed, released, { x: released.x + span(envRelease), y: ENV_BOTTOM }]
}

/** The settings a corner dragged to (`x`, `y`) changes, each time measured from the one before. */
export function junoEnvelopeAt(
  envelope: JunoEnvelope,
  point: number,
  x: number,
  y: number,
): Partial<JunoEnvelope> {
  const [peak, , released] = junoEnvelopePoints(envelope)
  const timeFrom = (from: number) => slider127(((x - from) / ENV_STAGE) * JUNO_SLIDER_MAX)
  const envSustain = slider127(((ENV_BOTTOM - y) / (ENV_BOTTOM - ENV_TOP)) * JUNO_SLIDER_MAX)
  const changes: Partial<JunoEnvelope>[] = [
    { envAttack: timeFrom(ENV_LEFT) },
    { envDecay: timeFrom(peak.x), envSustain },
    { envSustain },
    { envRelease: timeFrom(released.x) },
  ]
  return changes[point] ?? {}
}

/** The path of the envelope in its view box, from silence to silence. */
export function junoEnvelopePath(envelope: JunoEnvelope): string {
  const corners = junoEnvelopePoints(envelope).map(({ x, y }) => `L ${x} ${y}`)
  return [`M ${ENV_LEFT} ${ENV_BOTTOM}`, ...corners].join(' ')
}
