/**
 * The pieces of a patch's settings panel: a named section headed like the synth's own panel
 * labels, a setting shown on the site's rotary with its label and value beneath, and a switch.
 */
import { useId, useRef, type KeyboardEvent, type ReactNode } from 'react'

import { cn } from '@/lib/utils'
import { Knob } from '@/components/ui/knob'

export function PanelGroup({
  title,
  aside,
  note,
  className,
  children,
}: {
  title: string
  /** Beside the title, such as an operator's role. */
  aside?: ReactNode
  /** A line under the title about everything in the group. */
  note?: string
  className?: string
  children: ReactNode
}) {
  const headingId = useId()
  const noteId = useId()
  return (
    <div
      role="group"
      aria-labelledby={headingId}
      aria-describedby={note ? noteId : undefined}
      className={cn(
        'flex flex-col gap-3 rounded-sm border border-border bg-background p-3',
        className,
      )}
    >
      <div className="flex items-center justify-between gap-2">
        <h3
          id={headingId}
          className="font-display text-sm font-semibold tracking-[0.14em] text-muted-foreground uppercase"
        >
          {title}
        </h3>
        {aside}
      </div>
      {note && (
        <p id={noteId} className="text-xs text-muted-foreground">
          {note}
        </p>
      )}
      {children}
    </div>
  )
}

/** Rotaries line up at this diameter, and switches stand in a well as tall as the tallest. */
const KNOB_SIZE = 40
const controlHeight = 'h-20'
const itemClass = 'flex w-16 flex-col items-center gap-1 text-center'

/**
 * A setting on a knob, as a list item: the knob, then its label and value. Readers hear the label
 * and the value as `valueText`. Without `onChange` the knob is read only, and `describedBy` should
 * say why.
 */
export function PanelKnob({
  control,
  label,
  value,
  min,
  max,
  valueText,
  describedBy,
  onChange,
}: {
  /** Marks the item for tests and styling. */
  control?: string
  label: string
  value: number
  min: number
  max: number
  valueText: string
  describedBy?: string
  onChange?: (value: number) => void
}) {
  const id = useId()
  return (
    <li className={itemClass} data-control={control}>
      <div className={cn('flex items-center', controlHeight)}>
        <Knob
          id={id}
          readOnly={!onChange}
          onValueChange={onChange}
          size={KNOB_SIZE}
          min={min}
          max={max}
          value={value}
          aria-valuetext={valueText}
          aria-describedby={describedBy}
        />
      </div>
      <label htmlFor={id} className="text-xs leading-tight text-heading">
        {label}
      </label>
      <output htmlFor={id} aria-hidden className="font-mono text-xs text-muted-foreground">
        {valueText}
      </output>
    </li>
  )
}

/**
 * A switch as a small rocker standing on end: its positions in a well, the selected one on a key
 * cap. They're radio buttons, so the switch is one tab stop moved with the arrow keys; Home and
 * End go to the first and last. Four positions stand two by two, and `grid` lays out many more.
 */
export function PanelSwitch({
  control,
  label,
  options,
  position,
  grid = false,
  onSelect,
}: {
  /** Marks the item for tests and styling. */
  control?: string
  label: string
  options: readonly string[]
  /** The selected option. */
  position: number
  /** Eight to a row with the label hidden, as a picker of numbers whose group is titled. */
  grid?: boolean
  onSelect: (position: number) => void
}) {
  const name = useId()
  const labelId = useId()
  const inputs = useRef<(HTMLInputElement | null)[]>([])

  const jump = (event: KeyboardEvent) => {
    const to = { Home: 0, End: options.length - 1 }[event.key]
    if (to === undefined) return
    event.preventDefault()
    inputs.current[to]?.focus()
    onSelect(to)
  }

  const Item = grid ? 'div' : 'li'
  return (
    <Item className={grid ? undefined : itemClass} data-control={control}>
      <div
        role="radiogroup"
        aria-labelledby={labelId}
        className={cn('flex items-center', !grid && controlHeight)}
      >
        <div
          className={cn(
            'rounded-sm border border-field-edge bg-well p-0.5',
            grid
              ? 'grid grid-cols-8 gap-0.5'
              : options.length > 3
                ? 'grid grid-cols-2'
                : 'flex flex-col',
          )}
        >
          {options.map((option, index) => (
            <label
              key={option}
              className={cn(
                'relative flex h-6 min-w-7 cursor-pointer items-center justify-center rounded-xs font-display text-[10px] leading-tight font-semibold tracking-[0.12em] whitespace-nowrap uppercase has-focus-visible:outline-2 has-focus-visible:outline-glow',
                grid ? 'px-1' : 'px-2',
                index === position
                  ? 'bg-key text-key-ink shadow-[inset_0_-2px_0_var(--color-key-edge)]'
                  : 'text-muted-foreground hover:text-heading',
              )}
            >
              <input
                ref={(element) => {
                  inputs.current[index] = element
                }}
                type="radio"
                name={name}
                checked={index === position}
                onChange={() => onSelect(index)}
                onKeyDown={jump}
                className="sr-only"
              />
              {option}
            </label>
          ))}
        </div>
      </div>
      <span id={labelId} className={grid ? 'sr-only' : 'text-xs leading-tight text-heading'}>
        {label}
      </span>
    </Item>
  )
}

/**
 * An on/off setting as one of the MD-7's round lamps, lit while it's on. It's a checkbox read as a
 * switch, so Space flips it.
 */
export function PanelLamp({
  control,
  label,
  on,
  onChange,
}: {
  /** Marks the item for tests and styling. */
  control?: string
  label: string
  on: boolean
  onChange: (on: boolean) => void
}) {
  return (
    <li className={cn('flex items-center', controlHeight)} data-control={control}>
      <label className="relative flex min-h-6 cursor-pointer items-center gap-2">
        <input
          type="checkbox"
          role="switch"
          checked={on}
          aria-checked={on}
          onChange={(event) => onChange(event.target.checked)}
          className="peer sr-only"
        />
        <span
          aria-hidden
          className={cn(
            'size-3.5 rounded-full border peer-focus-visible:outline-2 peer-focus-visible:outline-offset-4 peer-focus-visible:outline-glow',
            on ? 'border-lamp-rim lamp-lit' : 'border-field-edge bg-well',
          )}
        />
        <span className="text-xs leading-tight text-heading">{label}</span>
      </label>
    </li>
  )
}
