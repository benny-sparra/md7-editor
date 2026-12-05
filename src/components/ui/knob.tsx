/**
 * A rotary knob drawn as an MD-7 disc seen from above: the flat aluminium platter with its notch,
 * inside a thin track whose arc lights in the accent colour from zero (or the bottom) to the value.
 *
 * Underneath sits a native range input, invisible and stretched over the knob, so the label,
 * `disabled`, the arrow keys, Page Up/Down and Home/End all come from the browser. Pointers drag
 * vertically (up raises the value), with Shift for fine steps.
 *
 * `readOnly` shows a value that can't be changed here: the input is disabled, as a range input
 * can't be read only, but the knob keeps its full strength rather than dimming like `disabled`.
 */
import { useRef, type InputHTMLAttributes, type PointerEvent } from 'react'

import { cn } from '@/lib/utils'

/** The knob turns 300 degrees, from seven o'clock to five o'clock. */
const SWEEP = 300
const ARC = { fill: 'none', strokeWidth: 5, strokeLinecap: 'round' } as const

/** An arc just outside the platter, between two angles measured clockwise from twelve. */
function arc(from: number, to: number): string {
  const point = (degrees: number) => {
    const radians = (degrees * Math.PI) / 180
    return `${50 + 46 * Math.sin(radians)} ${50 - 46 * Math.cos(radians)}`
  }
  return `M ${point(from)} A 46 46 0 ${to - from > 180 ? 1 : 0} 1 ${point(to)}`
}
/** Pixels of vertical drag for the whole range. */
const DRAG_PIXELS = 160

interface KnobProps extends Omit<
  InputHTMLAttributes<HTMLInputElement>,
  'type' | 'value' | 'defaultValue' | 'onChange' | 'min' | 'max' | 'step' | 'size'
> {
  value: number
  min: number
  max: number
  step?: number
  onValueChange?: (value: number) => void
  /** Outer diameter in pixels. */
  size?: number
}

export function Knob({
  value,
  min,
  max,
  step = 1,
  onValueChange,
  size = 56,
  disabled,
  readOnly,
  className,
  ...inputProps
}: KnobProps) {
  const input = useRef<HTMLInputElement>(null)
  const drag = useRef<{ y: number; value: number } | null>(null)
  const span = max - min
  const turn = span > 0 ? (Math.min(Math.max(value, min), max) - min) / span : 0
  const angle = -SWEEP / 2 + turn * SWEEP
  // A knob through zero, like tuning, fills from zero; otherwise from the bottom of its sweep.
  const origin = min < 0 && max > 0 ? -SWEEP / 2 + (-min / span) * SWEEP : -SWEEP / 2

  const commit = (next: number) => {
    const snapped = min + Math.round((next - min) / step) * step
    const clamped = Math.min(Math.max(snapped, min), max)
    if (clamped !== value) onValueChange?.(clamped)
  }

  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if (disabled || readOnly || event.button !== 0) return
    event.preventDefault()
    input.current?.focus()
    event.currentTarget.setPointerCapture?.(event.pointerId)
    drag.current = { y: event.clientY, value }
  }

  const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    if (!drag.current) return
    const pixels = (drag.current.y - event.clientY) * (event.shiftKey ? 0.1 : 1)
    commit(drag.current.value + (pixels / DRAG_PIXELS) * span)
  }

  const endDrag = () => {
    drag.current = null
  }

  return (
    <div
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={endDrag}
      onPointerCancel={endDrag}
      style={{ width: size, height: size }}
      className={cn(
        'relative shrink-0 touch-none rounded-full has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-glow',
        disabled
          ? 'cursor-not-allowed opacity-60'
          : readOnly
            ? 'cursor-default'
            : 'cursor-ns-resize',
        className,
      )}
    >
      <svg aria-hidden viewBox="0 0 100 100" className="absolute inset-0 size-full">
        <path d={arc(-SWEEP / 2, SWEEP / 2)} className="stroke-field-edge" {...ARC} />
        {angle !== origin && (
          <path
            d={arc(Math.min(origin, angle), Math.max(origin, angle))}
            className="stroke-accent"
            {...ARC}
          />
        )}
      </svg>
      <div
        aria-hidden
        style={{ transform: `rotate(${angle}deg)` }}
        className="md7-platter absolute inset-[13%]"
      />
      <input
        ref={input}
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        disabled={disabled || readOnly}
        onChange={(event) => commit(Number(event.target.value))}
        className="pointer-events-none absolute inset-0 size-full appearance-none opacity-0"
        {...inputProps}
      />
    </div>
  )
}
