/**
 * Vertical dragging for a control drawn over a native range input: up raises the value, with Shift
 * for fine steps, and the input takes focus so the keyboard carries on from there.
 */
import { useRef, type PointerEvent } from 'react'

export function useDragValue({
  value,
  min,
  max,
  step = 1,
  pixels,
  disabled,
  onValueChange,
}: {
  value: number
  min: number
  max: number
  step?: number
  /** How far to drag for the whole range. */
  pixels: number
  disabled?: boolean
  onValueChange?: (value: number) => void
}) {
  const input = useRef<HTMLInputElement>(null)
  const drag = useRef<{ y: number; value: number } | null>(null)

  const commit = (next: number) => {
    const snapped = min + Math.round((next - min) / step) * step
    const clamped = Math.min(Math.max(snapped, min), max)
    if (clamped !== value) onValueChange?.(clamped)
  }
  const endDrag = () => {
    drag.current = null
  }
  const handlers = {
    onPointerDown: (event: PointerEvent<HTMLDivElement>) => {
      if (disabled || event.button !== 0) return
      event.preventDefault()
      input.current?.focus()
      event.currentTarget.setPointerCapture?.(event.pointerId)
      drag.current = { y: event.clientY, value }
    },
    onPointerMove: (event: PointerEvent<HTMLDivElement>) => {
      if (!drag.current) return
      const moved = (drag.current.y - event.clientY) * (event.shiftKey ? 0.1 : 1)
      commit(drag.current.value + (moved / pixels) * (max - min))
    },
    onPointerUp: endDrag,
    onPointerCancel: endDrag,
  }
  return { input, commit, handlers }
}
