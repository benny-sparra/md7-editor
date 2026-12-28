/**
 * The open SD card in Home's Your sets panel (docs/plan/sets-build.md §2): its menu in the panel's
 * header, and under the sets its problems and its unused mic takes, each only when it has some.
 * New set's menu has the ways to open one.
 */
import { ChevronDown } from 'lucide-react'
import { useTranslation } from 'react-i18next'

import type { CardController } from '@/hooks/use-card'
import { RowMenu } from '@/components/ui/row-menu'
import { IssueList, cardFixes } from './issue-list'
import { MicTakes, unusedMicTakes } from './mic-takes'

/** The longest card name shown whole; a folder's can be any length. */
const NAME_CHARS = 24

/** Says which card is open, and closes it; nothing while none is. */
export function CardMenu({ card }: { card: CardController }) {
  const { t } = useTranslation()
  const { status, label, viaDevice, busy } = card.state
  if (status !== 'ready' || label === null) return null
  const short = label.length > NAME_CHARS ? `${label.slice(0, NAME_CHARS - 1)}…` : label
  return (
    <RowMenu
      label={viaDevice ? t('card.usb.connected') : t('card.current', { card: label })}
      text={viaDevice ? t('card.usb.connected') : t('card.current', { card: short })}
      variant="secondary"
      // The arrow goes after the words.
      className="flex-row-reverse"
      icon={<ChevronDown size={16} aria-hidden />}
      items={[
        {
          label: viaDevice ? t('card.usb.disconnect') : t('card.close'),
          onSelect: card.actions.close,
          disabled: busy !== null,
          description: busy !== null ? t('errors.card.busy') : undefined,
        },
      ]}
    />
  )
}

/** What else there is to say about the open card, under the sets. */
export function CardDetails({ card }: { card: CardController }) {
  const { t } = useTranslation()
  const { status, issues, cardSets } = card.state
  if (status !== 'ready') return null
  const takes = unusedMicTakes(card)
  return (
    <>
      {cardSets.broken.length > 0 && (
        <p className="mt-4 text-sm">{t('card.sets.broken', { count: cardSets.broken.length })}</p>
      )}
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
    </>
  )
}
