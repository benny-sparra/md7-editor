/** What every card-dependent screen shares: the card's last error and the open button. */
import { FolderOpen } from 'lucide-react'
import { useTranslation } from 'react-i18next'

import type { CardAction, CardController } from '@/hooks/use-card'
import { useDevice } from '@/lib/device/device-provider'
import { errorMessage } from '@/components/messages'
import { Button, Notice, Panel } from '@/components/ui/controls'
import { DiscIcon } from '@/components/ui/disc'

/**
 * SET4 adds messages for the Sets actions; until then they borrow the nearest old one.
 */
const legacyAction = (action: CardAction) =>
  action === 'apply' ? 'save' : action === 'plan' || action === 'import' ? 'load' : action

/** Shows the card's last error, saying what the app was doing. */
export function CardError({ card }: { card: CardController }) {
  const { t } = useTranslation()
  const { error } = card.state
  if (!error) return null
  return (
    <Notice tone="error" role="alert" className="mb-4">
      <p>
        {t(`card.errorAction.${legacyAction(error.action)}`)} {errorMessage(t, error.code)}
      </p>
      {error.path && <p className="font-mono text-xs break-all">{error.path}</p>}
      <Button variant="quiet" className="mt-1" onClick={card.actions.clearError}>
        {t('common.dismiss')}
      </Button>
    </Notice>
  )
}

/** The open button, which every card-dependent screen shows while no card is open. */
/** Secondary once a card is open, where it switches cards rather than starting the job. */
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

/** What a card-dependent screen shows while no card is open. */
export function NeedsCard({ card }: { card: CardController }) {
  const { t } = useTranslation()
  return (
    <Panel>
      <CardError card={card} />
      <p className="mb-3">{t('card.needed')}</p>
      <OpenCardButton card={card} />
    </Panel>
  )
}
