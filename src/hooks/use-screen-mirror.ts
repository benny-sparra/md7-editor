import { useEffect, useState, useSyncExternalStore } from 'react'

import type { LinkOpener } from '@/lib/screen/link'
import { ScreenMirror, type MirrorState } from '@/lib/screen/mirror'

export interface ScreenMirrorController {
  state: MirrorState
  connect: () => void
  disconnect: () => void
  pause: () => void
  resume: () => void
}

/** Mirrors Board A's screen through `opener`, and lets go of the link on unmount. */
export function useScreenMirror(opener: LinkOpener): ScreenMirrorController {
  const [mirror] = useState(() => new ScreenMirror(opener))
  const state = useSyncExternalStore(mirror.subscribe, mirror.getState)
  useEffect(
    () => () => {
      void mirror.disconnect()
    },
    [mirror],
  )
  return {
    state,
    connect: () => void mirror.connect(),
    disconnect: () => void mirror.disconnect(),
    pause: () => mirror.pause(),
    resume: () => mirror.resume(),
  }
}
