/**
 * A DX7 patch's voice, to change. The operators are tabs over the settings of one of them, which
 * the algorithm beside them and the levels under it pick too. The LFO, the pitch envelope and what
 * the MD-7's engine leaves out (ref 08 §2.2) share a strip of tabs below. A change is saved as the
 * user's own version of the patch, which Play and the keyboard then play; the factory voice is
 * kept, and Reset goes back to it.
 */
import { useId, useMemo, useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'

import type { Dx7Envelope, Dx7Operator, Dx7Voice } from '@/lib/patches/dx7'
import {
  DX7_LFO_WAVES,
  dx7BreakPointNote,
  dx7EnvelopeAt,
  dx7EnvelopePath,
  dx7EnvelopePoints,
  dx7Frequency,
  dx7LfoPath,
  dx7Panel,
} from '@/lib/patches/dx7-view'
import { cn } from '@/lib/utils'
import { Badge, inputClass } from '@/components/ui/controls'
import { InfoTip } from '@/components/ui/info-tip'
import { Segmented } from '@/components/ui/segmented'
import { ViewTabs } from '@/components/ui/view-tabs'
import { AlgorithmMap, AlgorithmPicker, describeRouting, frequencyText } from './dx7-algorithm'
import { EnvelopeGraph } from './envelope-graph'
import { PanelKnob, PanelLamp } from './panel-group'

const KEY = 'patches.dx7'
const STEPS = [0, 1, 2, 3] as const
/** The keyboard level scaling curves, in VCED order. */
const CURVES = ['minusLinear', 'minusExp', 'plusExp', 'plusLinear'] as const
const STRIP = ['lfo', 'pitchEnvelope', 'unused'] as const
const boxClass = 'flex min-w-0 flex-col gap-2 rounded-sm border border-border bg-background p-2.5'
const headerClass = 'flex min-h-8 flex-wrap items-center gap-x-3 gap-y-1'
const titleClass = 'text-sm font-semibold tracking-[0.06em]'
const knobsClass = 'flex flex-wrap justify-between gap-x-1 gap-y-2'

/** A knob whose value reads as the number itself unless `text` says otherwise. */
function Dial({
  label,
  value,
  min = 0,
  max = 99,
  text = String(value),
  describedBy,
  onChange,
}: {
  label: string
  value: number
  min?: number
  max?: number
  text?: string
  describedBy?: string
  onChange: (value: number) => void
}) {
  return (
    <PanelKnob
      label={label}
      value={value}
      min={min}
      max={max}
      valueText={text}
      describedBy={describedBy}
      onChange={onChange}
    />
  )
}

/** A rate or level, 0 to 99, as a number to type or step. */
function NumberField({
  label,
  value,
  onChange,
}: {
  label: string
  value: number
  onChange: (value: number) => void
}) {
  // What is being typed, which may not be a value yet.
  const [draft, setDraft] = useState<string | null>(null)
  return (
    <label className="flex min-w-0 flex-1 items-center justify-between gap-1 text-xs whitespace-nowrap text-muted-foreground">
      {label}
      <input
        type="number"
        min={0}
        max={99}
        value={draft ?? value}
        onChange={(event) => {
          const text = event.target.value
          setDraft(text)
          const next = Number(text)
          if (text !== '' && Number.isInteger(next) && next >= 0 && next <= 99) onChange(next)
        }}
        onBlur={() => setDraft(null)}
        className="h-6 w-8 [appearance:textfield] rounded-xs field text-center font-mono text-xs text-accent [&::-webkit-inner-spin-button]:appearance-none"
      />
    </label>
  )
}

/** An envelope's graph over its rates and levels, which set the same values. */
function EnvelopeFields({
  envelope,
  pitch = false,
  behind,
  onChange,
}: {
  envelope: Dx7Envelope
  pitch?: boolean
  /** Envelopes to compare it with. */
  behind?: readonly Dx7Envelope[]
  onChange: (envelope: Dx7Envelope) => void
}) {
  const { t } = useTranslation()
  const set = (part: 'rates' | 'levels', step: number, value: number) => {
    const next: [number, number, number, number] = [...envelope[part]]
    next[step] = value
    onChange({ ...envelope, [part]: next })
  }
  return (
    <div data-dial={pitch ? 'bend' : 'envelope'} className="flex flex-col gap-1.5">
      <EnvelopeGraph
        path={dx7EnvelopePath(envelope, pitch)}
        points={dx7EnvelopePoints(envelope, pitch)}
        baseline={pitch ? 88 : undefined}
        height={pitch ? 'h-16' : undefined}
        behind={behind?.map((other) => dx7EnvelopePath(other))}
        onDrag={(point, x, y) => {
          const { rate, level } = dx7EnvelopeAt(point, x, y, pitch)
          const rates: [number, number, number, number] = [...envelope.rates]
          const levels: [number, number, number, number] = [...envelope.levels]
          rates[point] = rate
          levels[point] = level
          onChange({ ...envelope, rates, levels })
        }}
      />
      <ul className="grid grid-cols-2 gap-1.5 xl:grid-cols-4">
        {STEPS.map((step) => (
          <li key={step} className="flex gap-2 rounded-xs border border-border px-1.5 py-0.5">
            <NumberField
              label={t(`${KEY}.rate`, { number: step + 1 })}
              value={envelope.rates[step]}
              onChange={(value) => set('rates', step, value)}
            />
            <NumberField
              label={t(`${KEY}.level`, { number: step + 1 })}
              value={envelope.levels[step]}
              onChange={(value) => set('levels', step, value)}
            />
          </li>
        ))}
      </ul>
    </div>
  )
}

/**
 * An operator's output level, as a bar lit in the carriers' colour when it's one of them. Its row
 * is marked while it's the operator being edited, and pressing its number makes it that: a shortcut
 * for the pointer to the operator's tab, which has the name, the state and the keyboard route.
 */
function LevelBar({
  operator,
  value,
  carrier,
  selected,
  onSelect,
  onChange,
}: {
  operator: number
  value: number
  carrier: boolean
  selected: boolean
  onSelect: () => void
  onChange: (value: number) => void
}) {
  const { t } = useTranslation()
  return (
    <li className={cn('flex items-center gap-1 rounded-xs pr-1.5', selected && 'bg-raised-hover')}>
      <button
        type="button"
        aria-hidden
        tabIndex={-1}
        onClick={onSelect}
        className={cn(
          'size-6 shrink-0 rounded-xs font-display text-sm font-bold hover:bg-heading/15 hover:text-heading',
          selected ? 'text-heading' : 'text-muted-foreground',
        )}
      >
        {operator}
      </button>
      <div className="relative h-6 min-w-0 flex-1 rounded-xs has-focus-visible:outline-2 has-focus-visible:outline-glow">
        <span
          aria-hidden
          className={cn(
            'absolute inset-x-0 inset-y-2 rounded-xs border bg-well',
            // The usual edge is too faint on the marked row.
            selected ? 'border-muted-foreground' : 'border-field-edge',
          )}
        />
        {/* The cap travels as the native thumb does: half its 16px width in from each end. */}
        <div aria-hidden className="absolute inset-x-2 inset-y-0">
          <span
            style={{ width: `calc(${(value / 99) * 100}% + 8px)` }}
            className={cn(
              'absolute inset-y-2.5 -left-2',
              carrier ? 'bg-accent' : 'bg-muted-foreground',
            )}
          />
          <span
            style={{ left: `${(value / 99) * 100}%` }}
            className="absolute inset-y-0.5 w-2 -translate-x-1/2 rounded-xs bg-heading"
          />
        </div>
        <input
          type="range"
          aria-label={t(`${KEY}.levelOf`, { number: operator })}
          min={0}
          max={99}
          value={value}
          onChange={(event) => onChange(Number(event.target.value))}
          className="absolute inset-0 size-full cursor-ew-resize opacity-0"
        />
      </div>
      <output aria-hidden className="w-5 text-right font-mono text-xs text-heading">
        {value}
      </output>
    </li>
  )
}

/** One operator's frequency and envelope, over the other operators' envelopes. */
function OperatorSettings({
  number,
  operator,
  others,
  carrier,
  onChange,
}: {
  number: number
  operator: Dx7Operator
  others: readonly Dx7Operator[]
  carrier: boolean
  onChange: (operator: Dx7Operator) => void
}) {
  const { t, i18n } = useTranslation()
  const frequencyId = useId()
  const signed = new Intl.NumberFormat(i18n.language, { signDisplay: 'exceptZero' })
  const set = (changes: Partial<Dx7Operator>) => onChange({ ...operator, ...changes })
  const fixed = operator.mode === 'fixed'
  const frequency = dx7Frequency(operator.mode, operator.coarse, operator.fine)
  return (
    <>
      {/* On a wide window it shares the tabs' line, at the end they leave free. */}
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 xl:h-10 xl:items-start xl:justify-end xl:border-b xl:border-border">
        <h3 className="sr-only">{t(`${KEY}.operator`, { number })}</h3>
        <span data-dial={carrier ? 'vibrato' : undefined} className="xl:mt-1.5">
          <Badge tone={carrier ? 'accent' : 'muted'}>
            {t(carrier ? `${KEY}.carrier` : `${KEY}.modulator`)}
          </Badge>
        </span>
        <span id={frequencyId} className="font-mono text-sm text-heading xl:mt-2">
          {frequencyText(t, frequency, i18n.language)}
        </span>
        <div className="max-xl:ml-auto">
          <Segmented
            label={t(`${KEY}.mode`)}
            options={[
              { value: 'ratio', label: t(`${KEY}.modes.ratio`) },
              { value: 'fixed', label: t(`${KEY}.modes.fixed`) },
            ]}
            value={operator.mode}
            onChange={(mode) => set({ mode })}
          />
        </div>
      </div>
      <EnvelopeFields
        envelope={operator.envelope}
        behind={others.map((other) => other.envelope)}
        onChange={(envelope) => set({ envelope })}
      />
      <ul className={knobsClass} data-dial="type">
        {/* A fixed frequency uses only the coarse value's last two bits: 1 Hz to 1 kHz. */}
        <Dial
          label={t(`${KEY}.coarse`)}
          value={fixed ? operator.coarse & 3 : operator.coarse}
          max={fixed ? 3 : 31}
          describedBy={frequencyId}
          onChange={(coarse) => set({ coarse })}
        />
        <Dial
          label={t(`${KEY}.fine`)}
          value={operator.fine}
          describedBy={frequencyId}
          onChange={(fine) => set({ fine })}
        />
        <Dial
          label={t(`${KEY}.col.detune`)}
          value={operator.detune - 7}
          min={-7}
          max={7}
          text={signed.format(operator.detune - 7)}
          onChange={(detune) => set({ detune: detune + 7 })}
        />
        <Dial
          label={t(`${KEY}.col.ampMod`)}
          value={operator.ampModSensitivity}
          max={3}
          onChange={(ampModSensitivity) => set({ ampModSensitivity })}
        />
      </ul>
    </>
  )
}

function LfoSettings({
  lfo,
  onChange,
}: {
  lfo: Dx7Voice['lfo']
  onChange: (changes: Partial<Dx7Voice['lfo']>) => void
}) {
  const { t } = useTranslation()
  const wave = Math.min(lfo.wave, DX7_LFO_WAVES.length - 1)
  return (
    <div data-dial="mod" className="grid items-center gap-4 sm:grid-cols-[2fr_3fr]">
      <div className="flex flex-col gap-2">
        <svg
          aria-hidden
          viewBox="0 0 400 100"
          preserveAspectRatio="none"
          className="h-12 w-full rounded-xs bg-well"
        >
          <path
            d={dx7LfoPath(DX7_LFO_WAVES[wave], lfo.speed)}
            fill="none"
            stroke="var(--color-glow)"
            strokeWidth={2}
            vectorEffect="non-scaling-stroke"
          />
        </svg>
        <label className="flex items-center gap-2 text-xs text-heading">
          {t(`${KEY}.wave`)}
          <select
            value={wave}
            onChange={(event) => onChange({ wave: Number(event.target.value) })}
            className={cn(inputClass, 'min-w-0 flex-1')}
          >
            {DX7_LFO_WAVES.map((name, index) => (
              <option key={name} value={index}>
                {t(`${KEY}.waves.${name}`)}
              </option>
            ))}
          </select>
        </label>
      </div>
      <ul className={knobsClass}>
        <Dial
          label={t(`${KEY}.speed`)}
          value={lfo.speed}
          onChange={(speed) => onChange({ speed })}
        />
        <Dial
          label={t(`${KEY}.pitchModDepth`)}
          value={lfo.pitchModDepth}
          onChange={(pitchModDepth) => onChange({ pitchModDepth })}
        />
        <Dial
          label={t(`${KEY}.ampModDepth`)}
          value={lfo.ampModDepth}
          onChange={(ampModDepth) => onChange({ ampModDepth })}
        />
        <Dial
          label={t(`${KEY}.pitchModSensitivity`)}
          value={lfo.pitchModSensitivity}
          max={7}
          onChange={(pitchModSensitivity) => onChange({ pitchModSensitivity })}
        />
      </ul>
    </div>
  )
}

/** What the MD-7 plays without: the picked operator's keyboard scaling, and the whole patch's. */
function UnusedSettings({
  voice,
  number,
  onOperator,
  onChange,
}: {
  voice: Dx7Voice
  /** The picked operator, 1 to 6. */
  number: number
  onOperator: (changes: Partial<Dx7Operator>) => void
  onChange: (changes: Partial<Dx7Voice>) => void
}) {
  const { t, i18n } = useTranslation()
  const id = useId()
  const signed = new Intl.NumberFormat(i18n.language, { signDisplay: 'exceptZero' })
  const { lfo } = voice
  const operator = voice.operators[number - 1]
  const scaling = operator.levelScaling
  const setScaling = (changes: Partial<Dx7Operator['levelScaling']>) =>
    onOperator({ levelScaling: { ...scaling, ...changes } })
  const curve = (label: 'leftCurve' | 'rightCurve') => (
    <Dial
      label={t(`${KEY}.unused.${label}`)}
      value={scaling[label]}
      max={CURVES.length - 1}
      text={t(`${KEY}.curve.${CURVES[scaling[label] & 3]}`)}
      onChange={(value) => setScaling({ [label]: value })}
    />
  )
  const group = (name: string, title: string, controls: ReactNode) => (
    <div
      role="group"
      aria-labelledby={`${id}-${name}`}
      aria-describedby={`${id}-note`}
      className="flex flex-col gap-1"
    >
      <h4 id={`${id}-${name}`} className="text-xs text-muted-foreground">
        {title}
      </h4>
      <ul className="flex flex-wrap gap-x-0.5 gap-y-2">{controls}</ul>
    </div>
  )
  return (
    <div className="flex flex-col gap-2" data-dial="resonance" data-tight>
      {/* Shown by the icon beside the tab. */}
      <span id={`${id}-note`} hidden>
        {t(`${KEY}.unusedNote`)}
      </span>
      <div className="flex flex-wrap justify-between gap-x-4 gap-y-2">
        {group(
          'operator',
          t(`${KEY}.operator`, { number }),
          <>
            <Dial
              label={t(`${KEY}.unused.velocity`)}
              value={operator.velocitySensitivity}
              max={7}
              onChange={(velocitySensitivity) => onOperator({ velocitySensitivity })}
            />
            <Dial
              label={t(`${KEY}.unused.rateScaling`)}
              value={operator.rateScaling}
              max={7}
              onChange={(rateScaling) => onOperator({ rateScaling })}
            />
            <Dial
              label={t(`${KEY}.unused.breakPoint`)}
              value={scaling.breakPoint}
              text={dx7BreakPointNote(scaling.breakPoint)}
              onChange={(breakPoint) => setScaling({ breakPoint })}
            />
            <Dial
              label={t(`${KEY}.unused.leftDepth`)}
              value={scaling.leftDepth}
              onChange={(leftDepth) => setScaling({ leftDepth })}
            />
            <Dial
              label={t(`${KEY}.unused.rightDepth`)}
              value={scaling.rightDepth}
              onChange={(rightDepth) => setScaling({ rightDepth })}
            />
            {curve('leftCurve')}
            {curve('rightCurve')}
          </>,
        )}
        {group(
          'patch',
          t(`${KEY}.wholePatch`),
          <>
            <Dial
              label={t(`${KEY}.unused.transpose`)}
              value={voice.transpose - 24}
              min={-24}
              max={24}
              text={signed.format(voice.transpose - 24)}
              onChange={(transpose) => onChange({ transpose: transpose + 24 })}
            />
            <Dial
              label={t(`${KEY}.unused.lfoDelay`)}
              value={lfo.delay}
              onChange={(delay) => onChange({ lfo: { ...lfo, delay } })}
            />
            <li>
              <ul>
                <PanelLamp
                  label={t(`${KEY}.unused.lfoSync`)}
                  on={lfo.sync}
                  onChange={(sync) => onChange({ lfo: { ...lfo, sync } })}
                />
                <PanelLamp
                  label={t(`${KEY}.unused.oscillatorSync`)}
                  on={voice.oscillatorSync}
                  onChange={(oscillatorSync) => onChange({ oscillatorSync })}
                />
              </ul>
            </li>
          </>,
        )}
      </div>
    </div>
  )
}

export function Dx7Editor({
  original,
  name,
  edit,
  onChange,
}: {
  /** The factory's voice. */
  original: Dx7Voice
  name: string
  /** The user's version of the voice, or null while it's the factory's. */
  edit: Dx7Voice | null
  /** A changed voice to save. */
  onChange: (voice: Dx7Voice) => void
}) {
  const { t, i18n } = useTranslation()
  const locale = i18n.language
  const voice = edit ?? original
  const panel = useMemo(() => dx7Panel(voice), [voice])
  /** The operator being edited, 1 to 6. */
  const [picked, setPicked] = useState(1)
  const [strip, setStrip] = useState<(typeof STRIP)[number]>('lfo')
  const operatorsId = useId()
  const stripId = useId()
  const algorithmId = useId()
  const set = (changes: Partial<Dx7Voice>) => onChange({ ...voice, ...changes })
  const setOperator = (number: number, changes: Partial<Dx7Operator>) =>
    set({
      operators: voice.operators.map((other, i) =>
        i === number - 1 ? { ...other, ...changes } : other,
      ),
    })
  /** Picks an operator with the pointer, with focus on its tab, so the arrow keys carry on there. */
  const pick = (number: number) => {
    setPicked(number)
    document.getElementById(`${operatorsId}-${number}`)?.focus({ preventScroll: true })
  }
  const role = (number: number) => panel.operators[number - 1].role

  const strips = {
    lfo: (
      <LfoSettings
        lfo={voice.lfo}
        onChange={(changes) => set({ lfo: { ...voice.lfo, ...changes } })}
      />
    ),
    pitchEnvelope: (
      <EnvelopeFields
        pitch
        envelope={voice.pitchEnvelope}
        onChange={(pitchEnvelope) => set({ pitchEnvelope })}
      />
    ),
    unused: (
      <UnusedSettings
        voice={voice}
        number={picked}
        onOperator={(changes) => setOperator(picked, changes)}
        onChange={set}
      />
    ),
  }

  return (
    <section
      aria-label={t('patches.settingsOf', { name })}
      data-panel="dx7"
      className="flex flex-col gap-2"
    >
      <div className="grid gap-2 lg:grid-cols-[20.5rem_minmax(0,1fr)]">
        <div role="group" aria-labelledby={algorithmId} data-dial="vibrato" className={boxClass}>
          <div className={headerClass}>
            <h3 id={algorithmId} className={titleClass}>
              {t(`${KEY}.algorithmNumber`, { number: voice.algorithm })}
            </h3>
            <InfoTip>{t(`${KEY}.carriersNote`)}</InfoTip>
            <div className="ml-auto">
              <AlgorithmPicker
                algorithm={voice.algorithm}
                onChange={(algorithm) => set({ algorithm })}
              />
            </div>
          </div>
          <div className="mx-auto my-auto w-full max-w-80">
            <AlgorithmMap
              algorithm={panel.algorithm}
              frequencies={panel.operators.map((op) =>
                frequencyText(t, op.frequency, locale, true),
              )}
              label={describeRouting(t, panel.algorithm, panel.routing, locale)}
              selected={picked}
              onSelect={pick}
            />
          </div>
          <div className="flex items-center gap-2">
            <ul aria-label={t(`${KEY}.levels`)} className="min-w-0 flex-1">
              {voice.operators.map((operator, index) => (
                <LevelBar
                  key={index}
                  operator={index + 1}
                  value={operator.outputLevel}
                  carrier={role(index + 1) === 'carrier'}
                  selected={picked === index + 1}
                  onSelect={() => pick(index + 1)}
                  onChange={(outputLevel) => setOperator(index + 1, { outputLevel })}
                />
              ))}
            </ul>
            <ul>
              <Dial
                label={t(`${KEY}.feedback`)}
                value={voice.feedback}
                max={7}
                onChange={(feedback) => set({ feedback })}
              />
            </ul>
          </div>
        </div>
        <div className="flex min-w-0 flex-col gap-2">
          <div className="grid gap-2 rounded-sm border border-border bg-background p-2.5">
            <div className="flex items-end gap-x-4 xl:z-10 xl:col-start-1 xl:row-start-1 xl:h-10 xl:self-start xl:justify-self-start">
              {/* The tabs are named with it. A phone has room for the tabs alone. */}
              <span
                aria-hidden
                className={cn(
                  titleClass,
                  'pb-2.5 font-display text-heading uppercase max-sm:hidden',
                )}
              >
                {t(`${KEY}.operators`)}
              </span>
              <ViewTabs
                label={t(`${KEY}.operators`)}
                idBase={operatorsId}
                value={`${picked}`}
                onChange={(id) => setPicked(Number(id))}
                items={voice.operators.map((_, index) => ({
                  id: `${index + 1}`,
                  label: `${index + 1}`,
                  name: t(`${KEY}.operatorTab`, { number: index + 1 }),
                }))}
              />
            </div>
            <div
              key={picked}
              role="tabpanel"
              id={`${operatorsId}-${picked}-panel`}
              aria-labelledby={`${operatorsId}-${picked}`}
              className="flex min-w-0 flex-col gap-2 xl:col-start-1 xl:row-start-1"
            >
              <OperatorSettings
                number={picked}
                operator={voice.operators[picked - 1]}
                others={voice.operators.filter((_, i) => i !== picked - 1)}
                carrier={role(picked) === 'carrier'}
                onChange={(operator) => setOperator(picked, operator)}
              />
            </div>
          </div>
          <div className={cn(boxClass, 'flex-1')}>
            <div className="flex">
              <div className="min-w-0 flex-1">
                <ViewTabs
                  label={t(`${KEY}.modulation`)}
                  idBase={stripId}
                  value={strip}
                  onChange={setStrip}
                  items={STRIP.map((id) => ({
                    id,
                    label: t(id === 'unused' ? `${KEY}.unused.title` : `${KEY}.${id}`),
                    apart: id === 'unused',
                  }))}
                />
              </div>
              {/* About the last tab, which it follows. The line under the tabs runs on beneath it. */}
              <div className="flex items-end border-b border-border pb-1.5 pl-1.5">
                <InfoTip hover>{t(`${KEY}.unusedNote`)}</InfoTip>
              </div>
            </div>
            {/* All three lie in one cell, so the strip keeps its height as they change. */}
            <div className="grid flex-1 items-center">
              {STRIP.map((id) => (
                <div
                  key={id}
                  role="tabpanel"
                  id={`${stripId}-${id}-panel`}
                  aria-labelledby={`${stripId}-${id}`}
                  style={{ visibility: id === strip ? undefined : 'hidden' }}
                  className="col-start-1 row-start-1 min-w-0"
                >
                  {strips[id]}
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </section>
  )
}
