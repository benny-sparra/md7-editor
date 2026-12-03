/**
 * A rotary knob drawn as the MD-7's disc: the aluminium face with its notch, inside a rim of
 * reference notches that light in signal orange up to the value.
 *
 * Underneath sits a native range input, invisible and stretched over the knob, so the label,
 * `disabled`, the arrow keys, Page Up/Down and Home/End all come from the browser. Pointers drag
 * vertically (up raises the value), with Shift for fine steps.
 */
import { useRef, type InputHTMLAttributes, type PointerEvent } from 'react'

import { cn } from '@/lib/utils'

/** The knob turns 300 degrees, from seven o'clock to five o'clock. */
const SWEEP = 300
/** Notch spacing matches the MD-7's 36-notch rim: one every 10 degrees. */
const NOTCH_DEGREES = 10
const NOTCHES = SWEEP / NOTCH_DEGREES + 1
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
  className,
  ...inputProps
}: KnobProps) {
  const input = useRef<HTMLInputElement>(null)
  const drag = useRef<{ y: number; value: number } | null>(null)
  const span = max - min
  const turn = span > 0 ? (Math.min(Math.max(value, min), max) - min) / span : 0
  const angle = -SWEEP / 2 + turn * SWEEP

  const commit = (next: number) => {
    const snapped = min + Math.round((next - min) / step) * step
    const clamped = Math.min(Math.max(snapped, min), max)
    if (clamped !== value) onValueChange?.(clamped)
  }

  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if (disabled || event.button !== 0) return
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
        disabled ? 'cursor-not-allowed opacity-60' : 'cursor-ns-resize',
        className,
      )}
    >
      <svg aria-hidden viewBox="0 0 100 100" className="absolute inset-0 size-full">
        {Array.from({ length: NOTCHES }, (_, index) => {
          const lit = index / (NOTCHES - 1) <= turn + 1e-9
          return (
            <line
              key={index}
              x1="50"
              y1="3"
              x2="50"
              y2="10"
              strokeWidth={lit ? 3.5 : 2.5}
              strokeLinecap="round"
              transform={`rotate(${-SWEEP / 2 + index * NOTCH_DEGREES} 50 50)`}
              className={lit ? 'stroke-accent' : 'stroke-field-edge'}
            />
          )
        })}
      </svg>
      <div
        aria-hidden
        style={{ transform: `rotate(${angle}deg)` }}
        className="md7-disc absolute inset-[18%]"
      />
      <input
        ref={input}
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        disabled={disabled}
        onChange={(event) => commit(Number(event.target.value))}
        className="pointer-events-none absolute inset-0 size-full appearance-none opacity-0"
        {...inputProps}
      />
    </div>
  )
}
