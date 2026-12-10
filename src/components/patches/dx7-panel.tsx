/**
 * A sound library voice's settings, read only, as the FM1 Editor & Librarian lays out a DX7 voice:
 * the algorithm with its diagram, the LFO and pitch envelope, then the six operators side by side,
 * each setting on the site's rotaries. What the MD-7's engine leaves out is set apart under its
 * own heading. A factory patch's voice can be changed instead, in `dx7-editor.tsx`, which shares
 * this file's diagram and traces.
 */
import type { TFunction } from 'i18next'
import { useId, useMemo } from 'react'
import { useTranslation } from 'react-i18next'

import type { Dx7Voice } from '@/lib/patches/dx7'
import { dx7Algorithms, getDx7OperatorRole, type Dx7Routing } from '@/lib/patches/dx7-algorithms'
import {
  DIAGRAM_GRID,
  algorithmViewBox,
  feedbackPath,
  linkPath,
  nodeX,
  nodeY,
} from '@/lib/patches/dx7-algorithm-layout'
import {
  DX7_LFO_WAVES,
  dx7EnvelopePath,
  dx7Panel,
  type Dx7EnvelopeView,
  type Dx7Frequency,
  type Dx7OperatorView,
} from '@/lib/patches/dx7-view'
import { cn } from '@/lib/utils'
import { formatNumber } from '@/components/format'
import { Badge } from '@/components/ui/controls'
import { PanelGroup, PanelKnob } from './panel-group'

const KEY = 'patches.dx7'
const cellClass = 'px-2 py-1.5 align-middle'
const headClass =
  'px-2 py-1 font-display text-[10px] font-normal tracking-[0.14em] text-muted-foreground uppercase'

export function frequencyText(
  t: TFunction,
  frequency: Dx7Frequency,
  locale: string,
  compact = false,
) {
  if (frequency.mode === 'ratio') {
    const ratio = formatNumber(frequency.ratio, locale, 2)
    return compact ? ratio : t(`${KEY}.ratio`, { value: ratio })
  }
  const { hz } = frequency
  const value = formatNumber(hz, locale, hz >= 1000 ? 0 : hz >= 10 ? 1 : 2)
  return compact ? `${value}Hz` : t('units.hz', { value })
}

const list = (locale: string, numbers: readonly number[]) =>
  new Intl.ListFormat(locale, { type: 'conjunction' }).format(numbers.map(String))

/** The algorithm in words, for readers who can't see the diagram. */
export function describeRouting(
  t: TFunction,
  algorithm: number,
  routing: Dx7Routing,
  locale: string,
) {
  const targets = new Map<number, number[]>()
  routing.modulators.forEach((modulators, index) => {
    for (const from of modulators) targets.set(from, [...(targets.get(from) ?? []), index + 1])
  })
  const { from, to } = routing.feedback
  return [
    t(`${KEY}.routing.algorithm`, { number: algorithm }),
    t(`${KEY}.routing.carriers`, {
      count: routing.carriers.length,
      operators: list(locale, routing.carriers),
    }),
    ...[...targets.keys()]
      .sort((a, b) => a - b)
      .map((op) =>
        t(`${KEY}.routing.modulates`, { from: op, to: list(locale, targets.get(op) ?? []) }),
      ),
    from === to
      ? t(`${KEY}.routing.feedbackSelf`, { operator: from })
      : t(`${KEY}.routing.feedbackLoop`, { from, to }),
  ].join(' ')
}

/** The algorithm as the DX7 prints it, each box carrying its operator's frequency. */
export function AlgorithmDiagram({
  algorithm,
  label,
  frequencies,
}: {
  algorithm: number
  label: string
  frequencies: readonly string[]
}) {
  const operators = dx7Algorithms[algorithm - 1]
  const { halfHeight, halfWidth } = DIAGRAM_GRID
  return (
    <svg
      role="img"
      aria-label={label}
      className="h-48 w-80 max-w-full self-center overflow-visible"
      viewBox={algorithmViewBox(operators)}
    >
      <g
        aria-hidden
        fill="none"
        stroke="var(--color-muted-foreground)"
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth={1.4}
      >
        {operators.map((operator) => (
          <path key={`link-${operator.id}`} d={linkPath(operator)} />
        ))}
        {operators.map((operator) => {
          const path = feedbackPath(operator)
          return path ? <path key={`feedback-${operator.id}`} d={path} /> : null
        })}
      </g>
      {operators.map((operator) => {
        const carrier = getDx7OperatorRole(operator) === 'carrier'
        const tone = carrier ? 'var(--color-glow)' : 'var(--color-foreground)'
        const x = nodeX(operator)
        const y = nodeY(operator)
        const frequency = frequencies[operator.id - 1]
        return (
          <g key={operator.id} aria-hidden>
            <rect
              x={x - halfWidth}
              y={y - halfHeight}
              width={halfWidth * 2}
              height={halfHeight * 2}
              rx={1.5}
              fill="var(--color-well)"
              stroke={tone}
              strokeWidth={carrier ? 1.8 : 1.2}
            />
            <text
              x={x}
              y={y - 0.8}
              fill={tone}
              fontSize={8}
              textAnchor="middle"
              className="font-mono"
            >
              {operator.id}
            </text>
            <text
              x={x}
              y={y + 6.6}
              fill={tone}
              fontSize={6}
              textAnchor="middle"
              className="font-mono"
              // A long fixed frequency narrows to fit the box.
              {...(frequency.length > 5
                ? { textLength: halfWidth * 2 - 3, lengthAdjust: 'spacingAndGlyphs' }
                : {})}
            >
              {frequency}
            </text>
          </g>
        )
      })}
    </svg>
  )
}

/** An envelope's trace, decoration beside its values. */
export function EnvelopeTrace({
  envelope,
  pitch = false,
  className,
}: {
  envelope: Dx7EnvelopeView
  pitch?: boolean
  className?: string
}) {
  return (
    <svg
      aria-hidden
      className={cn('block w-full rounded-xs bg-well', className)}
      preserveAspectRatio="none"
      viewBox="0 0 400 180"
    >
      {pitch && (
        <line
          x1={4}
          x2={396}
          y1={88}
          y2={88}
          stroke="var(--color-border-strong)"
          vectorEffect="non-scaling-stroke"
        />
      )}
      <path
        d={dx7EnvelopePath(envelope, pitch)}
        fill="none"
        stroke="var(--color-glow)"
        strokeLinejoin="round"
        strokeWidth={1.6}
        vectorEffect="non-scaling-stroke"
      />
    </svg>
  )
}

/** The four rate and level pairs, in a row each, with a sentence for readers. */
function EnvelopeValues({ envelope }: { envelope: Dx7EnvelopeView }) {
  const { t } = useTranslation()
  return (
    <>
      <span aria-hidden className="block font-mono text-xs whitespace-nowrap">
        <span className="text-muted-foreground">R </span>
        {envelope.rates.join(' ')}
        <br />
        <span className="text-muted-foreground">L </span>
        {envelope.levels.join(' ')}
      </span>
      <span className="sr-only">
        {t(`${KEY}.envelopeValues`, {
          rates: envelope.rates.join(', '),
          levels: envelope.levels.join(', '),
        })}
      </span>
    </>
  )
}

function Values({ items }: { items: readonly (readonly [string, string])[] }) {
  return (
    <dl className="grid grid-cols-[auto_auto] gap-x-4 gap-y-1 text-xs">
      {items.map(([label, value]) => (
        <div key={label} className="contents">
          <dt className="text-muted-foreground">{label}</dt>
          <dd className="text-right font-mono text-heading">{value}</dd>
        </div>
      ))}
    </dl>
  )
}

/** One operator as a card: its role, frequency, knobs and envelope. */
function Operator({ op, describedBy }: { op: Dx7OperatorView; describedBy: string }) {
  const { t, i18n } = useTranslation()
  const carrier = op.role === 'carrier'
  const signed = new Intl.NumberFormat(i18n.language, { signDisplay: 'exceptZero' })
  return (
    <li className="flex">
      <PanelGroup
        title={t(`${KEY}.operator`, { number: op.id })}
        aside={
          <Badge tone={carrier ? 'accent' : 'muted'}>
            {t(carrier ? `${KEY}.carrier` : `${KEY}.modulator`)}
          </Badge>
        }
        className="flex-1"
      >
        <p className="flex items-baseline justify-between gap-2 text-xs">
          <span className="text-muted-foreground">{t(`${KEY}.col.frequency`)}</span>
          <span className="font-mono text-sm text-heading">
            {frequencyText(t, op.frequency, i18n.language)}
          </span>
        </p>
        <ul className="flex justify-between gap-2">
          <PanelKnob
            label={t(`${KEY}.col.output`)}
            value={op.output}
            min={0}
            max={99}
            valueText={String(op.output)}
            describedBy={describedBy}
          />
          <PanelKnob
            label={t(`${KEY}.col.detune`)}
            value={op.detune}
            min={-7}
            max={7}
            valueText={signed.format(op.detune)}
            describedBy={describedBy}
          />
          <PanelKnob
            label={t(`${KEY}.col.ampMod`)}
            value={op.ampModSensitivity}
            min={0}
            max={3}
            valueText={String(op.ampModSensitivity)}
            describedBy={describedBy}
          />
        </ul>
        <div className="flex flex-col gap-1">
          <span className="text-xs text-muted-foreground">{t(`${KEY}.col.envelope`)}</span>
          <EnvelopeTrace envelope={op.envelope} className="h-12" />
          <EnvelopeValues envelope={op.envelope} />
        </div>
      </PanelGroup>
    </li>
  )
}

/** What the voice stores but the MD-7 plays without (ref 08 §2.2). */
function Unused({ operators, unused }: Pick<ReturnType<typeof dx7Panel>, 'operators' | 'unused'>) {
  const { t, i18n } = useTranslation()
  const signed = new Intl.NumberFormat(i18n.language, { signDisplay: 'exceptZero' })
  const onOff = (on: boolean) => t(on ? 'patches.juno.option.on' : 'patches.juno.option.off')
  const columns = [
    'velocity',
    'rateScaling',
    'breakPoint',
    'leftDepth',
    'rightDepth',
    'leftCurve',
    'rightCurve',
  ] as const
  return (
    <details className="group rounded-sm border border-border bg-background">
      <summary className="cursor-pointer px-3 py-2 text-xs text-muted-foreground hover:text-heading">
        {t(`${KEY}.unused.title`)}
      </summary>
      <div className="flex flex-col gap-3 border-t border-border p-3">
        <p className="text-xs text-muted-foreground">{t(`${KEY}.unused.intro`)}</p>
        <div className="overflow-x-auto">
          <table className="text-sm">
            <caption className="sr-only">{t(`${KEY}.unused.operators`)}</caption>
            <thead>
              <tr>
                <th scope="col" className={cn(headClass, 'text-left')}>
                  {t(`${KEY}.col.operator`)}
                </th>
                {columns.map((column) => (
                  <th key={column} scope="col" className={cn(headClass, 'text-left')}>
                    {t(`${KEY}.unused.${column}`)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-border font-mono text-xs">
              {operators.map(({ id, unused: u }) => (
                <tr key={id}>
                  <th scope="row" className={cn(cellClass, 'font-normal text-heading')}>
                    {id}
                  </th>
                  <td className={cellClass}>{u.velocitySensitivity}</td>
                  <td className={cellClass}>{u.rateScaling}</td>
                  <td className={cellClass}>{u.breakPoint}</td>
                  <td className={cellClass}>{u.leftDepth}</td>
                  <td className={cellClass}>{u.rightDepth}</td>
                  <td className={cellClass}>{t(`${KEY}.curve.${u.leftCurve}`)}</td>
                  <td className={cellClass}>{t(`${KEY}.curve.${u.rightCurve}`)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="max-w-56">
          <Values
            items={[
              [t(`${KEY}.unused.lfoDelay`), String(unused.lfoDelay)],
              [t(`${KEY}.unused.lfoSync`), onOff(unused.lfoSync)],
              [t(`${KEY}.unused.oscillatorSync`), onOff(unused.oscillatorSync)],
              [t(`${KEY}.unused.transpose`), signed.format(unused.transpose)],
            ]}
          />
        </div>
      </div>
    </details>
  )
}

export function Dx7Panel({ voice, name }: { voice: Dx7Voice; name: string }) {
  const { t, i18n } = useTranslation()
  const noteId = useId()
  const locale = i18n.language
  const panel = useMemo(() => dx7Panel(voice), [voice])
  const compact = panel.operators.map((op) => frequencyText(t, op.frequency, locale, true))
  const knob = (
    label: 'feedback' | 'wave' | 'speed' | 'pitchModDepth' | 'ampModDepth' | 'pitchModSensitivity',
    value: number,
    max: number,
    valueText = String(value),
  ) => (
    <PanelKnob
      label={t(`${KEY}.${label}`)}
      value={value}
      min={0}
      max={max}
      valueText={valueText}
      describedBy={noteId}
    />
  )
  return (
    <section
      aria-label={t('patches.settingsOf', { name })}
      className="@container flex flex-col gap-2"
    >
      <p id={noteId} className="text-xs text-muted-foreground">
        {t(`${KEY}.readOnly`)}
      </p>
      <div className="flex flex-wrap gap-2">
        <PanelGroup title={t(`${KEY}.algorithm`)} className="min-w-64 flex-1">
          <div className="flex flex-col gap-3">
            <ul className="flex gap-2">
              <PanelKnob
                label={t(`${KEY}.algorithm`)}
                value={panel.algorithm}
                min={1}
                max={32}
                valueText={String(panel.algorithm)}
                describedBy={noteId}
              />
              {knob('feedback', panel.feedback, 7)}
            </ul>
            <AlgorithmDiagram
              algorithm={panel.algorithm}
              frequencies={compact}
              label={describeRouting(t, panel.algorithm, panel.routing, locale)}
            />
          </div>
        </PanelGroup>
        <PanelGroup title={t(`${KEY}.lfo`)}>
          <ul className="flex gap-2">
            {knob(
              'wave',
              DX7_LFO_WAVES.indexOf(panel.lfo.wave),
              DX7_LFO_WAVES.length - 1,
              t(`${KEY}.waves.${panel.lfo.wave}`),
            )}
            {knob('speed', panel.lfo.speed, 99)}
            {knob('pitchModDepth', panel.lfo.pitchModDepth, 99)}
            {knob('ampModDepth', panel.lfo.ampModDepth, 99)}
            {knob('pitchModSensitivity', panel.lfo.pitchModSensitivity, 7)}
          </ul>
        </PanelGroup>
        <PanelGroup title={t(`${KEY}.pitchEnvelope`)} className="w-48">
          <EnvelopeTrace envelope={panel.pitchEnvelope} pitch className="h-16" />
          <EnvelopeValues envelope={panel.pitchEnvelope} />
        </PanelGroup>
      </div>
      <ul
        aria-label={t(`${KEY}.operators`)}
        className="grid gap-2 @md:grid-cols-2 @4xl:grid-cols-3"
      >
        {panel.operators.map((op) => (
          <Operator key={op.id} op={op} describedBy={noteId} />
        ))}
      </ul>
      <Unused operators={panel.operators} unused={panel.unused} />
    </section>
  )
}
