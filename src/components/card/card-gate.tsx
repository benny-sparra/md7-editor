/** The card's last error, shown wherever the card is used. */
import { useTranslation } from 'react-i18next'

import type { CardAction, CardController } from '@/hooks/use-card'
import { errorMessage } from '@/components/messages'
import { Button, Notice } from '@/components/ui/controls'

/** What the app was doing when the card failed, by action. */
const ACTION_KEYS: Record<CardAction, `card.errorAction.${CardAction}`> = {
  open: 'card.errorAction.open',
  load: 'card.errorAction.load',
  probe: 'card.errorAction.probe',
  backup: 'card.errorAction.backup',
  plan: 'card.errorAction.plan',
  apply: 'card.errorAction.apply',
  import: 'card.errorAction.import',
  remove: 'card.errorAction.remove',
}

/**
 * Shows the card's last error, saying what the app was doing and, for an apply that stopped,
 * what the card still holds.
 */
export function CardError({ card }: { card: CardController }) {
  const { t } = useTranslation()
  const { error } = card.state
  if (!error) return null
  return (
    <Notice tone="error" role="alert" className="mb-4">
      <p>
        {t(ACTION_KEYS[error.action])} {errorMessage(t, error.code)}
      </p>
      {error.step && <p>{t(`card.applyStopped.${error.step}`)}</p>}
      {error.path && <p className="font-mono text-xs break-all">{error.path}</p>}
      <Button variant="quiet" className="mt-1" onClick={card.actions.clearError}>
        {t('common.dismiss')}
      </Button>
    </Notice>
  )
}
