/**
 * The pieces of a patch's settings panel: a named section headed like the synth's own panel
 * labels, and a setting shown on the site's rotary with its label and value beneath.
 */
import { useId, type ReactNode } from 'react'

import { cn } from '@/lib/utils'
import { Knob } from '@/components/ui/knob'

export function PanelGroup({
  title,
  aside,
  className,
  children,
}: {
  title: string
  /** Beside the title, such as an operator's role. */
  aside?: ReactNode
  className?: string
  children: ReactNode
}) {
  const headingId = useId()
  return (
    <div
      role="group"
      aria-labelledby={headingId}
      className={cn(
        'flex flex-col gap-3 rounded-sm border border-border bg-background p-3',
        className,
      )}
    >
      <div className="flex items-center justify-between gap-2">
        <h3
          id={headingId}
          className="font-display text-[10px] tracking-[0.14em] text-muted-foreground uppercase"
        >
          {title}
        </h3>
        {aside}
      </div>
      {children}
    </div>
  )
}

/** Rotaries line up at this diameter, and switches stand in a well as tall as the tallest. */
const KNOB_SIZE = 40
export const controlHeight = 'h-20'
export const itemClass = 'flex w-16 flex-col items-center gap-1 text-center'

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
