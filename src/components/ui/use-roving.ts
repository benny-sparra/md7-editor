import { useState, type KeyboardEvent } from 'react'

/**
 * One tab stop for a row of like controls: the arrow keys along `orientation`, `Home` and `End`
 * move focus between them. Spread `itemProps(index)` on each control and put `onKeyDown` on their
 * container, or on each control when the container is a plain list marked `data-roving-group`.
 * Controls inside the container without `itemProps`, such as a field in an open popover, keep
 * their own keys.
 */
export function useRoving(count: number, orientation: 'horizontal' | 'vertical' = 'horizontal') {
  const [at, setAt] = useState(0)
  const stop = Math.max(0, Math.min(at, count - 1))

  const itemProps = (index: number) => ({
    tabIndex: index === stop ? 0 : -1,
    'data-roving': '',
    onFocus: () => setAt(index),
  })

  const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    const group = event.currentTarget.closest('[data-roving-group]') ?? event.currentTarget
    const items = Array.from(group.querySelectorAll<HTMLElement>('[data-roving]'))
    const from = items.indexOf(document.activeElement as HTMLElement)
    if (from < 0) return
    const [back, on] =
      orientation === 'horizontal' ? ['ArrowLeft', 'ArrowRight'] : ['ArrowUp', 'ArrowDown']
    const to = {
      [back]: Math.max(from - 1, 0),
      [on]: Math.min(from + 1, items.length - 1),
      Home: 0,
      End: items.length - 1,
    }[event.key]
    if (to === undefined) return
    event.preventDefault()
    items[to]?.focus()
  }

  return { itemProps, onKeyDown }
}
