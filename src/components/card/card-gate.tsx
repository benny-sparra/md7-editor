/** The card's last error, as a toast wherever the card is used. */
import { useTranslation } from 'react-i18next'

import type { CardAction, CardController } from '@/hooks/use-card'
import { FirmwareUpdateLink } from '@/components/gated/firmware-note'
import { errorMessage } from '@/components/messages'
import { Toast } from '@/components/ui/toast'

/** What the app was doing when the card failed, by action. */
const ACTION_KEYS: Record<CardAction, `card.errorAction.${CardAction}`> = {
  open: 'card.errorAction.open',
  load: 'card.errorAction.load',
  probe: 'card.errorAction.probe',
  backup: 'card.errorAction.backup',
  plan: 'card.errorAction.plan',
  apply: 'card.errorAction.apply',
  activate: 'card.errorAction.activate',
  import: 'card.errorAction.import',
  remove: 'card.errorAction.remove',
  patches: 'card.errorAction.patches',
}

/**
 * Shows the card's last error, saying what the app was doing and, for an apply that stopped,
 * what the card still holds.
 */
export function CardError({ card }: { card: CardController }) {
  const { t } = useTranslation()
  const { error } = card.state
  if (!error) return null
  const outdated = error.code === 'device.not-supported' || error.code === 'device.unknown-command'
  return (
    <Toast tone="error" onDismiss={card.actions.clearError}>
      <p>
        {t(ACTION_KEYS[error.action])} {errorMessage(t, error.code)}
      </p>
      {error.step && <p>{t(`card.applyStopped.${error.step}`)}</p>}
      {outdated && <FirmwareUpdateLink />}
      {error.path && <p className="font-mono text-xs break-all">{error.path}</p>}
    </Toast>
  )
}
