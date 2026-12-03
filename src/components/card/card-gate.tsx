/** The card's last error and the open button, shared by the card section and its panels. */
import { FolderOpen } from 'lucide-react'
import { useTranslation } from 'react-i18next'

import type { CardAction, CardController } from '@/hooks/use-card'
import { useDevice } from '@/lib/device/device-provider'
import { errorMessage } from '@/components/messages'
import { Button, Notice } from '@/components/ui/controls'
import { DiscIcon } from '@/components/ui/disc'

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

/**
 * The open button. Secondary once a card is open, where it switches cards rather than starting the
 * job.
 */
export function OpenCardButton({
  card,
  variant = 'primary',
}: {
  card: CardController
  variant?: 'primary' | 'secondary'
}) {
  const { t } = useTranslation()
  const device = useDevice()
  const busy = card.state.status === 'opening' || card.state.status === 'loading'
  return (
    <Button
      variant={variant}
      icon={busy ? <DiscIcon turning /> : <FolderOpen size={16} aria-hidden />}
      disabled={busy || !device.cardSupport.picker}
      aria-describedby={device.cardSupport.picker ? undefined : 'card-unsupported'}
      onClick={() => void card.actions.open()}
    >
      {busy ? t('card.opening') : device.emulator ? t('card.openDemo') : t('card.open')}
    </Button>
  )
}
