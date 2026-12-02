/**
 * The MD-7's MIDI link (docs/v1-spec.md §8), in the editor settings: asking for MIDI, the input,
 * whether the MD-7 is heard, and what it last sent. The kit's keys light as the MD-7 plays them.
 */
import { RotateCcw, Usb } from 'lucide-react'
import { useId, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'

import type { MonitorActions, MonitorState } from '@/hooks/use-monitor'
import { cn } from '@/lib/utils'
import { errorMessage, noteName } from '@/components/messages'
import { Button, Notice, inputClass } from '@/components/ui/controls'
import { DiscIcon } from '@/components/ui/disc'
import { IconButton } from '@/components/ui/icon-button'

export function Md7Link({
  monitor,
}: {
  monitor: { state: MonitorState; actions: MonitorActions }
}) {
  const { t } = useTranslation()
  const { state, actions } = monitor
  const portId = useId()
  const { outsideNotes, lastVelocity, channel, noteCount } = state.monitor
  const readings: [string, ReactNode, string?][] = [
    [t('monitor.channel'), channel ?? '—', 'monitor-channel'],
    [t('monitor.velocity'), lastVelocity ?? '—'],
    [t('monitor.notes'), noteCount, 'monitor-count'],
    [t('monitor.outside'), outsideNotes.length ? outsideNotes.map(noteName).join(' ') : '—'],
  ]

  return (
    <div className="flex flex-col gap-2.5 text-sm">
      {state.access !== 'ready' ? (
        <div className="flex flex-col items-start gap-2">
          {state.error && (
            <Notice tone="error" role="alert">
              {errorMessage(t, state.error)}
            </Notice>
          )}
          <p>{t('monitor.connectIntro')}</p>
          <Button
            variant="primary"
            icon={
              state.access === 'requesting' ? <DiscIcon turning /> : <Usb size={16} aria-hidden />
            }
            disabled={state.access === 'requesting'}
            onClick={() => void actions.connect()}
          >
            {state.access === 'requesting' ? t('monitor.connecting') : t('monitor.connect')}
          </Button>
        </div>
      ) : (
        <div className="flex flex-col gap-1.5">
          <div className="flex items-center gap-2">
            <label className="shrink-0 text-muted-foreground" htmlFor={portId}>
              {t('monitor.port')}
            </label>
            <select
              id={portId}
              className={cn(inputClass, 'min-w-0 flex-1')}
              value={state.autoDetect ? '' : (state.selectedId ?? '')}
              onChange={(event) => actions.select(event.target.value || null)}
            >
              <option value="">{t('monitor.autoDetect')}</option>
              {state.inputs.map((input) => (
                <option key={input.id} value={input.id}>
                  {input.state === 'connected'
                    ? input.name
                    : t('monitor.portDisconnected', { name: input.name })}
                </option>
              ))}
            </select>
          </div>
          {/* The header already shows a live link, so only problems take space here. */}
          <p
            role="status"
            className={state.connection === 'connected' ? 'sr-only' : 'text-heading'}
          >
            {t(`monitor.state.${state.connection}`)}
          </p>
          {state.connection !== 'connected' && <p>{t('monitor.help')}</p>}
        </div>
      )}
      <div className="flex items-end gap-2">
        <dl className="grid flex-1 grid-cols-4 gap-2">
          {readings.map(([label, value, testId]) => (
            <div key={label} className="min-w-0">
              <dt className="truncate text-xs text-muted-foreground" title={label}>
                {label}
              </dt>
              <dd className="truncate font-mono text-heading" data-testid={testId}>
                {value}
              </dd>
            </div>
          ))}
        </dl>
        <IconButton
          label={t('monitor.reset')}
          icon={<RotateCcw size={16} aria-hidden />}
          onClick={actions.reset}
        />
      </div>
    </div>
  )
}
