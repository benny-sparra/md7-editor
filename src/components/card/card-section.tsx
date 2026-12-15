/**
 * The SD card, under the sets on Home (docs/plan/sets-build.md §2): the sets on it, then, for an
 * open card, its problems and its unused mic takes, each only when it has some.
 */
import { useTranslation } from 'react-i18next'

import type { CardController } from '@/hooks/use-card'
import { Panel } from '@/components/ui/controls'
import { IssueList, cardFixes } from './issue-list'
import { CardSetsPanel } from './card-sets-panel'
import { MicTakes, unusedMicTakes } from './mic-takes'

export function CardExtras({ card }: { card: CardController }) {
  const { t } = useTranslation()
  if (card.state.status !== 'ready') return <CardSetsPanel card={card} />
  const { issues } = card.state
  const takes = unusedMicTakes(card)
  return (
    <>
      <CardSetsPanel card={card} />
      {issues.length > 0 && (
        <Panel title={t('card.issues.title')} labelledBy="issues-heading">
          <IssueList issues={issues} fixFor={cardFixes(card)} none={t('card.issues.none')} />
        </Panel>
      )}
      {takes.length > 0 && <MicTakes card={card} takes={takes} />}
    </>
  )
}
