/**
 * The pieces of the Sound design window, the same over USB and over plain MIDI: a section headed in
 * its MD-7 dial colour, a knob, a short switch for a section's header, and the filter and envelope
 * drawn as they're set. What the MD-7 hasn't said is grey, with a dash for its value.
 */
import { useId, useRef, type KeyboardEvent, type ReactNode } from 'react'

import { filterCurvePath, FILTER_CURVE_HEIGHT } from '@/lib/params/filter-curve'
import { junoEnvelopeAt, junoEnvelopePath, junoEnvelopePoints } from '@/lib/patches/juno-view'
import { cn } from '@/lib/utils'
import { Knob } from '@/components/ui/knob'
import { EnvelopeGraph } from './envelope-graph'
import type { Dial } from './panel-group'

/** Takes the colour out of a drawing of values that aren't known. */
const unknownClass = '[--color-glow:var(--color-field-edge)]'

export function SoundSection({
  title,
  dial,
  actions,
  children,
}: {
  title: string
  dial: Dial
  /** A switch at the end of the header. */
  actions?: ReactNode
  children: ReactNode
}) {
  const headingId = useId()
  return (
    <div
      role="group"
      aria-labelledby={headingId}
      data-dial={dial}
      className="rounded-sm border border-accent bg-background"
    >
      <div className="flex min-h-7 flex-wrap items-center justify-between gap-x-2 rounded-t-xs border-b border-accent bg-accent/20 px-2">
        <h3
          id={headingId}
          className="font-display text-xs font-bold tracking-[0.14em] text-heading uppercase"
        >
          {title}
        </h3>
        {actions}
      </div>
      <div className="flex flex-col gap-2 p-1.5">{children}</div>
    </div>
  )
}

/** The knobs of a section, spread evenly over its width. */
export function SoundKnobs({ children }: { children: ReactNode }) {
  return <div className="grid auto-cols-fr grid-flow-col">{children}</div>
}

/** What a control is called: the text shown, and the whole name where that is cut short. */
export interface SoundLabel {
  text: string
  name?: string
  title?: string
}

export function SoundKnob({
  label,
  dial,
  min,
  max,
  value,
  resting,
  valueText,
  disabled,
  describedBy,
  action,
  onChange,
}: {
  label: SoundLabel
  /** Its own colour, where that isn't the section's. */
  dial?: Dial
  min: number
  max: number
  /** `undefined` while the MD-7 hasn't said. */
  value: number | undefined
  /** Where the knob turns from while its value isn't known. */
  resting: number
  valueText: string
  disabled?: boolean
  describedBy?: string
  /** A button beside the value. */
  action?: ReactNode
  onChange: (value: number) => void
}) {
  const id = useId()
  const unknown = value === undefined
  return (
    <div
      data-dial={dial}
      className="flex min-w-0 flex-col items-center gap-0.5 text-center text-xs"
    >
      <Knob
        id={id}
        size={40}
        unknown={unknown}
        disabled={disabled}
        aria-label={label.name}
        aria-describedby={describedBy}
        aria-valuetext={valueText}
        min={min}
        max={max}
        value={value ?? resting}
        onValueChange={onChange}
      />
      <label htmlFor={id} title={label.title} className="leading-tight text-heading">
        {label.text}
      </label>
      <div className="flex h-4 items-center gap-1">
        {/* The slider says its own value. */}
        <output
          htmlFor={id}
          aria-hidden
          title={unknown ? valueText : undefined}
          className={cn(
            'font-mono text-[11px] whitespace-nowrap',
            unknown ? 'text-muted-foreground' : 'text-accent',
          )}
        >
          {unknown ? '—' : valueText}
        </output>
        {action}
      </div>
    </div>
  )
}

/**
 * A short list as one row of radio buttons: the arrow keys move between them, and Home and End go
 * to the first and last.
 */
export function SoundSwitch({
  legend,
  dial,
  options,
  value,
  disabled,
  describedBy,
  onChange,
}: {
  legend: string
  /** Its own colour, where that isn't the section's. */
  dial?: Dial
  options: readonly (SoundLabel & { value: number })[]
  /** `undefined` while the MD-7 hasn't said. */
  value: number | undefined
  disabled?: boolean
  describedBy?: string
  onChange: (value: number) => void
}) {
  const name = useId()
  const inputs = useRef<(HTMLInputElement | null)[]>([])

  const jump = (event: KeyboardEvent) => {
    const to = { Home: 0, End: options.length - 1 }[event.key]
    if (to === undefined) return
    event.preventDefault()
    inputs.current[to]?.focus()
    onChange(options[to].value)
  }

  return (
    <fieldset
      disabled={disabled}
      aria-describedby={describedBy}
      data-dial={dial}
      className="my-0.5 flex rounded-xs bg-well"
    >
      <legend className="sr-only">{legend}</legend>
      {options.map((option, index) => (
        <label
          key={option.value}
          title={option.title}
          className={cn(
            'relative flex h-6 min-w-6 cursor-pointer items-center justify-center rounded-xs px-1.5 font-display text-[11px] font-semibold tracking-[0.06em] has-focus-visible:outline-2 has-focus-visible:outline-glow has-disabled:cursor-not-allowed has-disabled:opacity-60',
            option.value === value
              ? 'bg-accent text-on-accent'
              : 'text-muted-foreground hover:text-heading',
          )}
        >
          <input
            ref={(element) => {
              inputs.current[index] = element
            }}
            type="radio"
            name={name}
            className="sr-only"
            aria-label={option.name}
            checked={option.value === value}
            onChange={() => onChange(option.value)}
            onKeyDown={jump}
          />
          {option.text}
        </label>
      ))}
    </fieldset>
  )
}

/** The filter's shape. It draws what the knobs under it say, so assistive technology skips it. */
export function FilterGraph({
  type,
  cutoff,
  resonance,
}: Record<'type' | 'cutoff' | 'resonance', number | undefined>) {
  const known = type !== undefined && cutoff !== undefined && resonance !== undefined
  // An open low pass, as the MD-7 starts with.
  const path = filterCurvePath(type ?? 1, cutoff ?? 127, resonance ?? 0)
  return (
    <div
      aria-hidden
      data-filter-graph={known ? 'known' : 'unknown'}
      className={cn('rounded-xs bg-well', !known && unknownClass)}
    >
      <svg
        className="block h-14 w-full"
        preserveAspectRatio="none"
        viewBox={`0 0 400 ${FILTER_CURVE_HEIGHT}`}
      >
        <path
          d={`${path} L 400 ${FILTER_CURVE_HEIGHT} L 0 ${FILTER_CURVE_HEIGHT} Z`}
          fill="var(--color-glow)"
          fillOpacity={0.14}
        />
        <path
          d={path}
          fill="none"
          stroke="var(--color-glow)"
          strokeLinejoin="round"
          strokeWidth={2}
          vectorEffect="non-scaling-stroke"
        />
      </svg>
    </div>
  )
}

const STAGES = ['attack', 'decay', 'sustain', 'release'] as const
type Stage = (typeof STAGES)[number]

/** The amplitude envelope, drawn and dragged on the scale of the Juno patches' (0 to 127). */
export function SoundEnvelope({
  values,
  disabled = false,
  onChange,
}: {
  values: Partial<Record<Stage, number>>
  disabled?: boolean
  onChange: (stage: Stage, value: number) => void
}) {
  const known = STAGES.every((stage) => values[stage] !== undefined)
  const envelope = {
    envAttack: values.attack ?? 0,
    envDecay: values.decay ?? 0,
    envSustain: values.sustain ?? 127,
    envRelease: values.release ?? 0,
  }
  const drag = (point: number, x: number, y: number) => {
    if (disabled) return
    const { envAttack, envDecay, envSustain, envRelease } = junoEnvelopeAt(envelope, point, x, y)
    const changed = { attack: envAttack, decay: envDecay, sustain: envSustain, release: envRelease }
    for (const stage of STAGES) {
      const value = changed[stage]
      if (value !== undefined && value !== values[stage]) onChange(stage, value)
    }
  }
  return (
    <div className={known ? undefined : unknownClass}>
      <EnvelopeGraph
        path={junoEnvelopePath(envelope)}
        points={junoEnvelopePoints(envelope)}
        stages={known ? STAGES : undefined}
        height="h-12"
        onDrag={drag}
      />
    </div>
  )
}
