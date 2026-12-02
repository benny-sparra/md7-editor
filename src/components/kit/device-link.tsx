/**
 * The MD-7's MIDI link on the Kit screen (docs/v1-spec.md §8): the input, whether the MD-7 is heard,
 * and what it last sent. The kit's keys light as the MD-7 plays them; the message log opens from
 * the footer.
 */
import { RotateCcw, Usb } from 'lucide-react'
import { useId } from 'react'
import { useTranslation } from 'react-i18next'

import type { MonitorActions, MonitorState } from '@/hooks/use-monitor'
import { cn } from '@/lib/utils'
import { errorMessage, noteName } from '@/components/messages'
import { Button, Notice, Panel, inputClass } from '@/components/ui/controls'
import { DiscIcon } from '@/components/ui/disc'

export function DeviceLink({
  monitor,
}: {
  monitor: { state: MonitorState; actions: MonitorActions }
}) {
  const { t } = useTranslation()
  const { state, actions } = monitor
  const portId = useId()
  const { outsideNotes, lastVelocity, channel, noteCount } = state.monitor

  return (
    <Panel title={t('monitor.title')} labelledBy={`${portId}-h`}>
      <div className="flex flex-col gap-3 text-sm">
        {state.access !== 'ready' ? (
          <div className="flex flex-col items-start gap-2">
            {state.error && (
              <Notice tone="error" role="alert">
                {errorMessage(t, state.error)}
              </Notice>
            )}
            <p className="text-sm">{t('monitor.connectIntro')}</p>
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
            <label className="flex items-center gap-2 text-muted-foreground" htmlFor={portId}>
              {t('monitor.port')}
            </label>
            <select
              id={portId}
              className={cn(inputClass, 'w-full')}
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
            <p role="status" className="text-heading">
              {t(`monitor.state.${state.connection}`)}
            </p>
            {state.connection !== 'connected' && <p>{t('monitor.help')}</p>}
          </div>
        )}
        <p>
          {t('monitor.outside')}{' '}
          <span className="font-mono text-heading">
            {outsideNotes.length ? outsideNotes.map(noteName).join(' ') : '—'}
          </span>
        </p>
        <dl className="grid grid-cols-3 gap-2">
          <div>
            <dt className="text-muted-foreground">{t('monitor.channel')}</dt>
            <dd className="font-mono text-lg text-heading" data-testid="monitor-channel">
              {channel ?? '—'}
            </dd>
          </div>
          <div>
            <dt className="text-muted-foreground">{t('monitor.velocity')}</dt>
            <dd className="font-mono text-lg text-heading">{lastVelocity ?? '—'}</dd>
          </div>
          <div>
            <dt className="text-muted-foreground">{t('monitor.notes')}</dt>
            <dd className="font-mono text-lg text-heading" data-testid="monitor-count">
              {noteCount}
            </dd>
          </div>
        </dl>
        <div className="flex items-start justify-between gap-2">
          <p className="text-xs text-muted-foreground">{t('monitor.cc7Note')}</p>
          <Button
            className="shrink-0"
            icon={<RotateCcw size={16} aria-hidden />}
            onClick={actions.reset}
          >
            {t('monitor.reset')}
          </Button>
        </div>
      </div>
    </Panel>
  )
}
