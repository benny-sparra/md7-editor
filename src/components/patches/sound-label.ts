import type { TFunction } from 'i18next'

import { tKey } from '@/components/messages'
import type { SoundLabel } from './sound-panel'

/** The short form of a label for the Sound design window, or the whole label if it has none. */
export const shortText = (t: TFunction, key: string) =>
  tKey(t, `short.${key}`, { defaultValue: tKey(t, key) })

/**
 * A label shown as `text`, with the name assistive technology hears: the whole label, led by the
 * short form where that isn't part of it, so what's seen can be spoken.
 */
export function soundLabel(full: string, text: string): SoundLabel {
  if (text === full) return { text }
  const within = full.toLowerCase().includes(text.toLowerCase())
  return { text, name: within ? full : `${text}, ${full}`, title: full }
}
