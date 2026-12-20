/**
 * A DX7 patch's voice, to change: the algorithm picked from a grid beside its diagram, the
 * LFO and pitch envelope, then one operator at a time behind six tabs. A change is saved as the
 * user's own version of the patch, which Play and the keyboard then play; the factory voice is
 * kept, and Reset goes back to it. What the MD-7's engine leaves out (ref 08 §2.2) is set apart
 * and says so.
 */
import { useId, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'

import type { Dx7Envelope, Dx7Operator, Dx7Voice } from '@/lib/patches/dx7'
import {
  DX7_LFO_WAVES,
  dx7BreakPointNote,
  dx7EnvelopeAt,
  dx7EnvelopePath,
  dx7EnvelopePoints,
  dx7Frequency,
  dx7Panel,
} from '@/lib/patches/dx7-view'
import { Badge } from '@/components/ui/controls'
import { ViewTabs } from '@/components/ui/view-tabs'
import { AlgorithmDiagram, describeRouting, frequencyText } from './dx7-algorithm'
import { EditHeader } from './edit-header'
import { EnvelopeGraph } from './envelope-graph'
import {
  PanelGroup,
  PanelKnob,
  PanelLamp,
  PanelSwitch,
  panelClass,
  panelRowClass,
} from './panel-group'

const KEY = 'patches.dx7'
const ALGORITHMS = Array.from({ length: 32 }, (_, i) => String(i + 1))
const OPERATORS = ['1', '2', '3', '4', '5', '6'] as const
const STEPS = [0, 1, 2, 3] as const
/** The keyboard level scaling curves, in VCED order. */
const CURVES = ['minusLinear', 'minusExp', 'plusExp', 'plusLinear'] as const
const rowClass = 'flex flex-wrap justify-around gap-2'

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

/** An envelope's graph, whose corners drag, over knobs for its four rates and four levels. */
function EnvelopeKnobs({
  envelope,
  pitch = false,
  onChange,
}: {
  envelope: Dx7Envelope
  pitch?: boolean
  onChange: (envelope: Dx7Envelope) => void
}) {
  const { t } = useTranslation()
  const row = (part: 'rates' | 'levels', label: 'rate' | 'level') => (
    <ul className="flex flex-wrap justify-around gap-1">
      {STEPS.map((step) => (
        <Dial
          key={step}
          label={t(`${KEY}.${label}`, { number: step + 1 })}
          value={envelope[part][step]}
          onChange={(value) => {
            const next: [number, number, number, number] = [...envelope[part]]
            next[step] = value
            onChange({ ...envelope, [part]: next })
          }}
        />
      ))}
    </ul>
  )
  return (
    <>
      <EnvelopeGraph
        path={dx7EnvelopePath(envelope, pitch)}
        points={dx7EnvelopePoints(envelope, pitch)}
        baseline={pitch ? 88 : undefined}
        onDrag={(point, x, y) => {
          const { rate, level } = dx7EnvelopeAt(point, x, y, pitch)
          const rates: [number, number, number, number] = [...envelope.rates]
          const levels: [number, number, number, number] = [...envelope.levels]
          rates[point] = rate
          levels[point] = level
          onChange({ ...envelope, rates, levels })
        }}
      />
      {row('rates', 'rate')}
      {row('levels', 'level')}
    </>
  )
}

/** One operator's settings, in three groups. */
function OperatorSettings({
  operator,
  carrier,
  onChange,
}: {
  operator: Dx7Operator
  carrier: boolean
  onChange: (operator: Dx7Operator) => void
}) {
  const { t, i18n } = useTranslation()
  const frequencyId = useId()
  const signed = new Intl.NumberFormat(i18n.language, { signDisplay: 'exceptZero' })
  const set = (changes: Partial<Dx7Operator>) => onChange({ ...operator, ...changes })
  const scaling = operator.levelScaling
  const setScaling = (changes: Partial<Dx7Operator['levelScaling']>) =>
    set({ levelScaling: { ...scaling, ...changes } })
  const fixed = operator.mode === 'fixed'
  const frequency = dx7Frequency(operator.mode, operator.coarse, operator.fine)
  const curve = (label: 'leftCurve' | 'rightCurve') => (
    <Dial
      label={t(`${KEY}.unused.${label}`)}
      value={scaling[label]}
      max={CURVES.length - 1}
      text={t(`${KEY}.curve.${CURVES[scaling[label] & 3]}`)}
      onChange={(value) => setScaling({ [label]: value })}
    />
  )
  return (
    <div className={panelClass}>
      <div className={panelRowClass}>
        <PanelGroup title={t(`${KEY}.frequencyAndLevel`)} dial="type" className="flex-1">
          <p className="flex items-baseline gap-2 text-xs">
            <span className="text-muted-foreground">{t(`${KEY}.col.frequency`)}</span>
            <span id={frequencyId} className="font-mono text-sm text-heading">
              {frequencyText(t, frequency, i18n.language)}
            </span>
            <span className="ml-auto">
              <Badge tone={carrier ? 'accent' : 'muted'}>
                {t(carrier ? `${KEY}.carrier` : `${KEY}.modulator`)}
              </Badge>
            </span>
          </p>
          <ul className={rowClass}>
            <PanelSwitch
              label={t(`${KEY}.mode`)}
              options={[t(`${KEY}.modes.ratio`), t(`${KEY}.modes.fixed`)]}
              position={fixed ? 1 : 0}
              onSelect={(position) => set({ mode: position === 1 ? 'fixed' : 'ratio' })}
            />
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
              label={t(`${KEY}.col.output`)}
              value={operator.outputLevel}
              onChange={(outputLevel) => set({ outputLevel })}
            />
            <Dial
              label={t(`${KEY}.col.ampMod`)}
              value={operator.ampModSensitivity}
              max={3}
              onChange={(ampModSensitivity) => set({ ampModSensitivity })}
            />
          </ul>
        </PanelGroup>
        <PanelGroup title={t(`${KEY}.col.envelope`)} dial="envelope" className="flex-1">
          <EnvelopeKnobs envelope={operator.envelope} onChange={(envelope) => set({ envelope })} />
        </PanelGroup>
      </div>
      <PanelGroup title={t(`${KEY}.scaling`)} note={t(`${KEY}.unusedNote`)} dial="keyboard">
        <ul className={rowClass}>
          <Dial
            label={t(`${KEY}.unused.velocity`)}
            value={operator.velocitySensitivity}
            max={7}
            onChange={(velocitySensitivity) => set({ velocitySensitivity })}
          />
          <Dial
            label={t(`${KEY}.unused.rateScaling`)}
            value={operator.rateScaling}
            max={7}
            onChange={(rateScaling) => set({ rateScaling })}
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
        </ul>
      </PanelGroup>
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
  /** A changed voice to save, or null to go back to the original. */
  onChange: (voice: Dx7Voice | null) => void
}) {
  const { t, i18n } = useTranslation()
  const locale = i18n.language
  const voice = edit ?? original
  const panel = useMemo(() => dx7Panel(voice), [voice])
  const [tab, setTab] = useState<(typeof OPERATORS)[number]>('1')
  const tabsId = useId()
  const root = useRef<HTMLElement>(null)
  const signed = new Intl.NumberFormat(locale, { signDisplay: 'exceptZero' })
  const set = (changes: Partial<Dx7Voice>) => onChange({ ...voice, ...changes })
  const { lfo } = voice
  const setLfo = (changes: Partial<Dx7Voice['lfo']>) => set({ lfo: { ...lfo, ...changes } })
  const at = Number(tab) - 1

  return (
    <section
      ref={root}
      // Focused after a reset, as the button that asked for it is gone.
      tabIndex={-1}
      aria-label={t('patches.settingsOf', { name })}
      className="flex flex-col gap-2"
    >
      <EditHeader name={name} edited={edit !== null} onReset={() => onChange(null)} panel={root} />
      <div className={panelClass}>
        <div className={panelRowClass}>
          <PanelGroup
            title={t(`${KEY}.algorithm`)}
            note={t(`${KEY}.carriersNote`)}
            dial="vibrato"
            className="min-w-64 flex-1"
          >
            <div className="flex flex-wrap items-center gap-4">
              <PanelSwitch
                grid
                label={t(`${KEY}.algorithm`)}
                options={ALGORITHMS}
                position={voice.algorithm - 1}
                onSelect={(position) => set({ algorithm: position + 1 })}
              />
              <ul className="flex">
                <Dial
                  label={t(`${KEY}.feedback`)}
                  value={voice.feedback}
                  max={7}
                  onChange={(feedback) => set({ feedback })}
                />
              </ul>
            </div>
            <AlgorithmDiagram
              algorithm={panel.algorithm}
              frequencies={panel.operators.map((op) =>
                frequencyText(t, op.frequency, locale, true),
              )}
              label={describeRouting(t, panel.algorithm, panel.routing, locale)}
            />
          </PanelGroup>
          <div className="flex grow flex-col gap-1.5">
            <PanelGroup title={t(`${KEY}.lfo`)} dial="mod">
              <ul className={rowClass}>
                <Dial
                  label={t(`${KEY}.wave`)}
                  value={lfo.wave}
                  max={DX7_LFO_WAVES.length - 1}
                  text={t(`${KEY}.waves.${panel.lfo.wave}`)}
                  onChange={(wave) => setLfo({ wave })}
                />
                <Dial
                  label={t(`${KEY}.speed`)}
                  value={lfo.speed}
                  onChange={(speed) => setLfo({ speed })}
                />
                <Dial
                  label={t(`${KEY}.pitchModDepth`)}
                  value={lfo.pitchModDepth}
                  onChange={(pitchModDepth) => setLfo({ pitchModDepth })}
                />
                <Dial
                  label={t(`${KEY}.ampModDepth`)}
                  value={lfo.ampModDepth}
                  onChange={(ampModDepth) => setLfo({ ampModDepth })}
                />
                <Dial
                  label={t(`${KEY}.pitchModSensitivity`)}
                  value={lfo.pitchModSensitivity}
                  max={7}
                  onChange={(pitchModSensitivity) => setLfo({ pitchModSensitivity })}
                />
              </ul>
            </PanelGroup>
            <PanelGroup title={t(`${KEY}.pitchEnvelope`)} dial="bend" className="flex-1">
              <EnvelopeKnobs
                pitch
                envelope={voice.pitchEnvelope}
                onChange={(pitchEnvelope) => set({ pitchEnvelope })}
              />
            </PanelGroup>
          </div>
        </div>
        <PanelGroup title={t(`${KEY}.operators`)} dial="filter">
          <ViewTabs
            label={t(`${KEY}.operators`)}
            idBase={tabsId}
            value={tab}
            onChange={setTab}
            items={OPERATORS.map((id) => ({ id, label: t(`${KEY}.operatorTab`, { number: id }) }))}
          />
          <div role="tabpanel" id={`${tabsId}-${tab}-panel`} aria-labelledby={`${tabsId}-${tab}`}>
            <OperatorSettings
              key={tab}
              operator={voice.operators[at]}
              carrier={panel.operators[at].role === 'carrier'}
              onChange={(operator) =>
                set({ operators: voice.operators.map((other, i) => (i === at ? operator : other)) })
              }
            />
          </div>
        </PanelGroup>
        <PanelGroup title={t(`${KEY}.unused.title`)} note={t(`${KEY}.unusedNote`)} dial="resonance">
          <ul className={rowClass}>
            <Dial
              label={t(`${KEY}.unused.transpose`)}
              value={voice.transpose - 24}
              min={-24}
              max={24}
              text={signed.format(voice.transpose - 24)}
              onChange={(transpose) => set({ transpose: transpose + 24 })}
            />
            <Dial
              label={t(`${KEY}.unused.lfoDelay`)}
              value={lfo.delay}
              onChange={(delay) => setLfo({ delay })}
            />
            <PanelLamp
              label={t(`${KEY}.unused.lfoSync`)}
              on={lfo.sync}
              onChange={(sync) => setLfo({ sync })}
            />
            <PanelLamp
              label={t(`${KEY}.unused.oscillatorSync`)}
              on={voice.oscillatorSync}
              onChange={(oscillatorSync) => set({ oscillatorSync })}
            />
          </ul>
        </PanelGroup>
      </div>
    </section>
  )
}
