/** The rings that spread from a key or pad each time it's struck (`KeyRipple` draws them). */
import { useCallback, useState } from 'react'

export interface Ripple {
  /** Goes up with each strike; as a React key it plays the animation again. */
  count: number
  /** The octave the key was struck in, for its colour. */
  octave: number
}

export function useRipples() {
  const [ripples, setRipples] = useState<Readonly<Record<number, Ripple>>>({})
  /** Sends a ring out from a key. */
  const strike = useCallback((key: number, octave = 0) => {
    setRipples((current) => ({
      ...current,
      [key]: { count: (current[key]?.count ?? 0) + 1, octave },
    }))
  }, [])
  return { ripples, strike }
}
