/** A Set's standing on the open card in words (docs/plan/sysex-sync.md §5). */
import type { TFunction } from 'i18next'

import type { SetOnCard } from '@/lib/sets/drift'

/** Such as "Active on MD-7, changed". */
export function cardMark(t: TFunction, onCard: SetOnCard, viaDevice: boolean): string {
  const changed = onCard.drift !== 'none' && onCard.drift !== 'unknown'
  const where = viaDevice ? 'device' : 'card'
  const how = onCard.active ? (changed ? 'activeChanged' : 'active') : changed ? 'onChanged' : 'on'
  return t(`sets.mark.${where}.${how}`)
}
