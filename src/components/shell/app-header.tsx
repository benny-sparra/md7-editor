import { Activity, FlaskConical, HardDrive, Keyboard, Save } from 'lucide-react'
import { useTranslation } from 'react-i18next'

import type { CardController } from '@/hooks/use-card'
import type { MonitorState } from '@/hooks/use-monitor'
import { useDevice } from '@/lib/device/device-provider'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/controls'

/**
 * The aluminium top plate: the name, then a read-out in the style of the device's screen with the
 * MIDI link, the open card and whether it has unsaved changes, then Save.
 */
export function AppHeader({
  card,
  monitor,
  deviceOpen,
  onToggleDevice,
  monitorOpen,
  onToggleMonitor,
}: {
  card: CardController
  monitor: MonitorState
  deviceOpen: boolean
  onToggleDevice: () => void
  monitorOpen: boolean
  onToggleMonitor: () => void
}) {
  const { t } = useTranslation()
  const device = useDevice()
  const { status, label, dirty, saving, writable } = card.state
  const connected = monitor.connection === 'connected'

  return (
    <header className="relative z-20 border-b border-black/50 metal">
      <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-5 gap-y-2 px-4 py-2.5">
        <div className="flex items-center gap-3">
          <h1 className="text-2xl text-metal-ink">{t('app.heading')}</h1>
          {device.emulator && (
            <span className="inline-flex items-center gap-1 rounded-xs bg-metal-ink px-1.5 py-0.5 text-xs font-medium text-metal-hi">
              <FlaskConical size={12} aria-hidden />
              {t('app.emulatorBadge')}
            </span>
          )}
          <Button
            className="px-2 py-1 text-xs"
            aria-pressed={monitorOpen}
            icon={<Activity size={14} aria-hidden />}
            onClick={onToggleMonitor}
          >
            {t('app.monitorToggle')}
          </Button>
          {device.emulator && (
            <Button
              className="px-2 py-1 text-xs"
              aria-pressed={deviceOpen}
              icon={<Keyboard size={14} aria-hidden />}
              onClick={onToggleDevice}
            >
              {t('app.deviceToggle')}
            </Button>
          )}
        </div>
        <div className="order-3 flex w-full min-w-0 flex-wrap items-center gap-x-4 gap-y-1 device-screen px-3 py-1.5 text-sm sm:order-2 sm:ml-auto sm:w-auto">
          <p className="flex items-center gap-2" aria-live="polite">
            <span
              aria-hidden
              className={cn(
                'size-2 rounded-full',
                connected ? 'bg-glow shadow-[0_0_6px_var(--color-glow)]' : 'bg-metal-ink-muted',
              )}
            />
            <span className={connected ? 'text-glow' : 'text-metal-lo'}>
              {t(`app.midi.${monitor.connection}`)}
            </span>
          </p>
          {status === 'ready' ? (
            <span className="flex min-w-0 items-center gap-2 text-metal">
              <HardDrive size={15} aria-hidden />
              <span className="truncate font-mono text-heading">{label}</span>
              {dirty && (
                <span className="rounded-xs border border-warning/60 px-1.5 text-xs text-warning">
                  {t('app.unsaved')}
                </span>
              )}
            </span>
          ) : (
            <span className="text-metal-lo">{t('app.noCard')}</span>
          )}
        </div>
        {status === 'ready' && (
          <Button
            className="order-2 ml-auto sm:order-3 sm:ml-0"
            variant="primary"
            icon={<Save size={16} aria-hidden />}
            disabled={!dirty || saving || !writable}
            onClick={() => void card.actions.save()}
          >
            {saving ? t('card.saving') : t('card.save')}
          </Button>
        )}
      </div>
    </header>
  )
}
