/**
 * The open SD card on Home (docs/plan/sets-build.md §2): one panel of its sets, then its problems
 * and its unused mic takes, each only when it has some. New set's menu has the ways to open one.
 */
import { useTranslation } from 'react-i18next'

import type { CardController } from '@/hooks/use-card'
import { IssueList, cardFixes } from './issue-list'
import { CardSetsPanel, type OnDevice } from './card-sets-panel'
import { MicTakes, unusedMicTakes } from './mic-takes'

/** Everything about the open card, in one panel; nothing while none is open. */
export function CardPanel({ card, onDevice }: { card: CardController; onDevice: OnDevice }) {
  const { t } = useTranslation()
  const ready = card.state.status === 'ready'
  const { issues } = card.state
  const takes = ready ? unusedMicTakes(card) : []
  return (
    <CardSetsPanel card={card} onDevice={onDevice}>
      {issues.length > 0 && (
        <section aria-labelledby="issues-heading" className="mt-4 border-t border-border pt-4">
          <h3 id="issues-heading" className="mb-3 text-base">
            {t('card.issues.title')}
          </h3>
          <IssueList
            issues={issues}
            fixFor={cardFixes(card)}
            none={t('card.issues.none')}
            heading="h4"
          />
        </section>
      )}
      {takes.length > 0 && <MicTakes card={card} takes={takes} />}
    </CardSetsPanel>
  )
}
