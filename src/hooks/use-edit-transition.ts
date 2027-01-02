/**
 * Changes between the Synth screen's list and a patch's editor as a view transition, whichever way
 * the address changed: a button, a double-click, or the browser's Back and Forward. `index.css` has
 * the movement. With reduced motion, or a browser without view transitions, it changes at once.
 */
import { useLayoutEffect, useState } from 'react'
import { flushSync } from 'react-dom'

/**
 * Says whether the panel over the list is scrolled out of view, so the patch's row moves to and
 * from the editor in its place. Measured whenever the list is about to be pictured.
 */
function markSource() {
  const name = document.querySelector('[data-now-playing] h2')
  if (!name) return
  const away = name.getBoundingClientRect().bottom <= 0
  document.documentElement.toggleAttribute('data-patch-from-row', away)
}

/**
 * The patch to show in the editor, or undefined for the list: `asked`, held back for the moment the
 * browser takes to picture the screen that is leaving.
 */
export function useEditTransition(asked: number | undefined): number | undefined {
  const [shown, setShown] = useState(asked)
  const changing = (asked === undefined) !== (shown === undefined)
  // From one patch to the next nothing moves, so there's nothing to wait for.
  if (!changing && asked !== shown) setShown(asked)

  useLayoutEffect(() => {
    if (!changing) return
    const still = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    if (still || !('startViewTransition' in document)) {
      setShown(asked)
      return
    }
    let wanted = true
    markSource()
    const transition = document.startViewTransition(() => {
      if (!wanted) return
      flushSync(() => setShown(asked))
      markSource()
    })
    // Rejects when the animation is skipped, as in a hidden tab. The screen changes all the same.
    transition.ready.catch(() => undefined)
    return () => {
      wanted = false
    }
  }, [changing, asked])

  return changing ? shown : asked
}
