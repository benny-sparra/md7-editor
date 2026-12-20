/**
 * A vertical fader like those on a Juno-106: a cap on a slot between scale marks, the slot lit in
 * the accent colour up to the cap. As with `Knob`, a native range input sits underneath, invisible,
 * so the label and the keyboard come from the browser.
 */
import type { InputHTMLAttributes } from 'react'

import { cn } from '@/lib/utils'
import { useDragValue } from './use-drag-value'

const HEIGHT = 96
const CAP = 14
const TRAVEL = HEIGHT - CAP
const MARKS = Array.from({ length: 11 }, (_, i) => i)

interface FaderProps extends Omit<
  InputHTMLAttributes<HTMLInputElement>,
  'type' | 'value' | 'defaultValue' | 'onChange' | 'min' | 'max' | 'step' | 'disabled' | 'readOnly'
> {
  value: number
  min: number
  max: number
  onValueChange: (value: number) => void
}

export function Fader({ value, min, max, onValueChange, ...inputProps }: FaderProps) {
  const { input, commit, handlers } = useDragValue({
    value,
    min,
    max,
    pixels: TRAVEL,
    onValueChange,
  })
  const up = ((Math.min(Math.max(value, min), max) - min) / (max - min)) * TRAVEL
  return (
    <div
      {...handlers}
      style={{ height: HEIGHT }}
      className="relative w-10 shrink-0 cursor-ns-resize touch-none rounded-xs has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-glow"
    >
      <div aria-hidden className="absolute inset-x-1" style={{ top: CAP / 2, height: TRAVEL }}>
        {MARKS.map((mark) => (
          <span
            key={mark}
            style={{ top: `${mark * 10}%` }}
            className={cn(
              'absolute h-px -translate-y-1/2 bg-field-edge',
              mark % 5 === 0 ? 'inset-x-0' : 'inset-x-1.5 opacity-60',
            )}
          />
        ))}
        <span className="absolute -inset-y-1 left-1/2 w-2 -translate-x-1/2 rounded-xs border border-field-edge bg-well" />
        <span
          style={{ height: up }}
          className="absolute bottom-0 left-1/2 w-1 -translate-x-1/2 bg-accent"
        />
      </div>
      <div
        aria-hidden
        style={{ bottom: up, height: CAP }}
        className="absolute inset-x-2 fader-cap"
      />
      <input
        ref={input}
        type="range"
        min={min}
        max={max}
        value={value}
        onChange={(event) => commit(Number(event.target.value))}
        className="pointer-events-none absolute inset-0 size-full appearance-none opacity-0"
        {...inputProps}
      />
    </div>
  )
}
