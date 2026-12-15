/** How a Set in this browser stands on the open card (docs/plan/sysex-sync.md §5). */
import type { CardState } from '@/hooks/use-card'
import type { SetId } from '@/lib/sets/types'

export function cardMark(card: CardState, id: SetId): 'active' | 'on' | null {
  if (card.status !== 'ready') return null
  // A card that doesn't list its sets may still be playing one this browser applied to it.
  const playing = card.activeSet.id ?? (card.manifestText === null ? null : card.matchedSetId)
  if (playing === id) return 'active'
  return card.cardSets.sets.some((set) => set.id === id) ? 'on' : null
}
