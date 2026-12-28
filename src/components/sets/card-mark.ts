/** A Set's standing on the open card in words (docs/plan/sysex-sync.md §5). */
import type { TFunction } from 'i18next'

import type { SetOnCard } from '@/lib/sets/drift'

/** Such as "On MD-7, edited". */
export function cardMark(t: TFunction, onCard: SetOnCard, viaDevice: boolean): string {
  const changed = onCard.drift !== 'none' && onCard.drift !== 'unknown'
  const where = viaDevice ? 'device' : 'card'
  const how = onCard.active ? (changed ? 'activeChanged' : 'active') : changed ? 'onChanged' : 'on'
  return t(`sets.mark.${where}.${how}`)
}

/** The same, saying which side changed for the Set the card plays. */
export function cardMarkInFull(t: TFunction, onCard: SetOnCard, viaDevice: boolean): string {
  const { active, drift } = onCard
  return active && drift !== 'none' && drift !== 'unknown'
    ? t(`card.drift.active.${viaDevice ? 'device' : 'card'}.${drift}`)
    : cardMark(t, onCard, viaDevice)
}
