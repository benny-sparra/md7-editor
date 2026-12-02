import { FlaskConical, HardDrive, Save } from 'lucide-react'
import { useTranslation } from 'react-i18next'

import type { CardController } from '@/hooks/use-card'
import type { MonitorState } from '@/hooks/use-monitor'
import { useDevice } from '@/lib/device/device-provider'
import { cn } from '@/lib/utils'
import { Badge, Button } from '@/components/ui/controls'

export function AppHeader({ card, monitor }: { card: CardController; monitor: MonitorState }) {
  const { t } = useTranslation()
  const device = useDevice()
  const { status, label, dirty, saving, writable } = card.state

  return (
    <header className="border-b border-border">
      <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-6 gap-y-2 px-4 py-3">
        <div className="flex items-center gap-3">
          <h1 className="text-2xl">{t('app.heading')}</h1>
          {device.emulator && (
            <Badge tone="accent">
              <FlaskConical size={12} aria-hidden />
              {t('app.emulatorBadge')}
            </Badge>
          )}
        </div>
        <p className="flex items-center gap-2 text-sm" aria-live="polite">
          <span
            aria-hidden
            className={cn(
              'size-2',
              monitor.connection === 'connected' ? 'bg-accent' : 'bg-muted-foreground',
            )}
          />
          {t(`app.midi.${monitor.connection}`)}
        </p>
        <div className="ml-auto flex items-center gap-3">
          {status === 'ready' ? (
            <>
              <span className="flex items-center gap-2 text-sm">
                <HardDrive size={16} aria-hidden />
                <span className="font-mono text-heading">{label}</span>
                {dirty && <Badge tone="warning">{t('app.unsaved')}</Badge>}
              </span>
              <Button
                variant="primary"
                icon={<Save size={16} aria-hidden />}
                disabled={!dirty || saving || !writable}
                onClick={() => void card.actions.save()}
              >
                {saving ? t('card.saving') : t('card.save')}
              </Button>
            </>
          ) : (
            <span className="text-sm text-muted-foreground">{t('app.noCard')}</span>
          )}
        </div>
      </div>
    </header>
  )
}
