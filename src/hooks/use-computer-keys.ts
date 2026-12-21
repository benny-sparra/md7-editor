import { useEffect, useRef, useState } from 'react'

import { computerKeyLabel, kitKeyForCode } from '@/lib/computer-keys'

type LayoutMap = ReadonlyMap<string, string>
/** The Keyboard Map API (Chromium); not in TypeScript's DOM types. */
type WithKeyboard = Navigator & { keyboard?: { getLayoutMap?: () => Promise<LayoutMap> } }

/**
 * Typing here is text or another widget's keys, not playing. Sliders, radio buttons and tick boxes
 * take no letters, so a sound can be played straight after moving its knob. A dialog marked
 * `data-plays-keys`, such as a sound's editor, leaves the letters to the keys too.
 */
const OWN_KEYS =
  'input:not([type="range"], [type="radio"], [type="checkbox"]), textarea, select, [contenteditable]:not([contenteditable="false"]), dialog:not([data-plays-keys]), [role="dialog"], [popover], [role="menu"]'

export function ownsKeys(target: EventTarget | null) {
  return target instanceof Element && target.closest(OWN_KEYS) !== null
}

/** What the user's keyboard layout prints on each physical key, where the browser can say. */
export function useKeyboardLayout() {
  const [layout, setLayout] = useState<LayoutMap>()

  useEffect(() => {
    let live = true
    ;(navigator as WithKeyboard).keyboard?.getLayoutMap?.().then(
      (map) => live && setLayout(map),
      () => {},
    )
    return () => {
      live = false
    }
  }, [])

  return layout
}

/**
 * Plays the kit from the computer keyboard (`@/lib/computer-keys`) while mounted. `onPress` runs
 * once per press, not on auto-repeat; `held` lists the kit keys down now.
 */
export function useComputerKeys(onPress: (key: number) => void) {
  const [held, setHeld] = useState<readonly number[]>([])
  const layout = useKeyboardLayout()
  const onPressRef = useRef(onPress)
  onPressRef.current = onPress

  useEffect(() => {
    const down = (event: KeyboardEvent) => {
      const key = kitKeyForCode(event.code)
      if (key === null || event.defaultPrevented) return
      if (event.ctrlKey || event.metaKey || event.altKey || ownsKeys(event.target)) return
      event.preventDefault()
      if (!event.repeat) onPressRef.current(key)
      setHeld((keys) => (keys.includes(key) ? keys : [...keys, key]))
    }
    const up = (event: KeyboardEvent) => {
      const key = kitKeyForCode(event.code)
      if (key !== null) setHeld((keys) => keys.filter((other) => other !== key))
    }
    const releaseAll = () => setHeld([])
    window.addEventListener('keydown', down)
    window.addEventListener('keyup', up)
    window.addEventListener('blur', releaseAll)
    return () => {
      window.removeEventListener('keydown', down)
      window.removeEventListener('keyup', up)
      window.removeEventListener('blur', releaseAll)
    }
  }, [])

  return { held, label: (key: number) => computerKeyLabel(key, layout) }
}
