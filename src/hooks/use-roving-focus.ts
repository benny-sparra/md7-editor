/**
 * One tab stop for a group of like controls (AGENTS.md, Accessibility): the control last focused
 * takes the tab stop, and the arrow keys, Home and End move focus along the group.
 */
import { useRef, useState, type KeyboardEvent } from 'react'

interface RovingItem {
  ref: (element: HTMLElement | null) => void
  tabIndex: 0 | -1
  onFocus: () => void
  onKeyDown: (event: KeyboardEvent) => void
}

export interface Roving {
  /** The props for control `index`. */
  item: (index: number) => RovingItem
  /** Moves focus, and the tab stop, to control `index` (clamped to the group). */
  focus: (index: number) => void
}

/** `count` controls in a row (Left and Right) or a column (Up and Down); both work either way. */
export function useRovingFocus(count: number): Roving {
  const [focus, setFocus] = useState(0)
  const elements = useRef<(HTMLElement | null)[]>([])
  const stop = Math.max(0, Math.min(focus, count - 1))

  const focusAt = (index: number) => {
    const to = Math.max(0, Math.min(index, count - 1))
    setFocus(to)
    elements.current[to]?.focus()
  }

  const item = (index: number): RovingItem => ({
    ref: (element) => {
      elements.current[index] = element
    },
    tabIndex: index === stop ? 0 : -1,
    onFocus: () => setFocus(index),
    onKeyDown: (event) => {
      const last = count - 1
      const to = {
        ArrowRight: Math.min(index + 1, last),
        ArrowDown: Math.min(index + 1, last),
        ArrowLeft: Math.max(index - 1, 0),
        ArrowUp: Math.max(index - 1, 0),
        Home: 0,
        End: last,
      }[event.key]
      if (to === undefined) return
      event.preventDefault()
      focusAt(to)
    },
  })
  return { item, focus: focusAt }
}
