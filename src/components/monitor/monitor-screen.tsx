/**
 * F5: the live monitor (docs/v1-spec.md §8): port picker and live key bed. The message log opens
 * from the footer.
 */
import { Info, RotateCcw, Usb } from 'lucide-react'
import { useId } from 'react'
import { useTranslation } from 'react-i18next'

import type { MonitorActions, MonitorState } from '@/hooks/use-monitor'
import { cn } from '@/lib/utils'
import { Md7Device, keyCapClass } from '@/components/device/md7-device'
import { errorMessage, kitKeyName, noteName } from '@/components/messages'
import { Button, Notice, Panel, inputClass, labelClass } from '@/components/ui/controls'

export function MonitorScreen({
  monitor,
}: {
  monitor: { state: MonitorState; actions: MonitorActions }
}) {
  const { t } = useTranslation()
  const { state, actions } = monitor
  const portId = useId()
  const { heldNotes, outsideNotes, lastVelocity, channel, noteCount } = state.monitor

  return (
    <div className="flex flex-col gap-4">
      <h2 className="text-xl">{t('monitor.title')}</h2>
      <Panel title={t('monitor.connection')} labelledBy={`${portId}-h`}>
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
              icon={<Usb size={16} aria-hidden />}
              disabled={state.access === 'requesting'}
              onClick={() => void actions.connect()}
            >
              {state.access === 'requesting' ? t('monitor.connecting') : t('monitor.connect')}
            </Button>
          </div>
        ) : (
          <div className="flex flex-col gap-3">
            <label className={labelClass} htmlFor={portId}>
              {t('monitor.port')}
            </label>
            <select
              id={portId}
              className={cn(inputClass, 'max-w-md')}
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
            <p role="status" className="text-sm text-heading">
              {t(`monitor.state.${state.connection}`)}
            </p>
            {state.connection !== 'connected' && <p className="text-sm">{t('monitor.help')}</p>}
          </div>
        )}
      </Panel>

      <Panel
        title={t('monitor.keys')}
        labelledBy={`${portId}-keys`}
        actions={
          <Button icon={<RotateCcw size={16} aria-hidden />} onClick={actions.reset}>
            {t('monitor.reset')}
          </Button>
        }
      >
        <Md7Device
          controls={false}
          label={t('monitor.keyBed')}
          className="max-w-lg"
          screen={
            <>
              <span>{t('monitor.screenChannel', { channel: channel ?? '—' })}</span>
              <span className="text-glow/70">
                {t('monitor.screenVelocity', { velocity: lastVelocity ?? '—' })}
              </span>
            </>
          }
          renderKey={(key, black) => {
            const held = heldNotes.includes(60 + key)
            return (
              <span
                role="img"
                data-key={key}
                data-held={held}
                aria-label={
                  held
                    ? t('monitor.keyHeld', { note: kitKeyName(key) })
                    : t('monitor.key', { note: kitKeyName(key) })
                }
                className={cn(
                  'flex w-full items-end justify-center pb-1 text-[10px] font-medium',
                  black ? 'h-10' : 'h-14',
                  keyCapClass(black, held),
                )}
              >
                {kitKeyName(key)}
              </span>
            )
          }}
        />
        <p className="mt-3 text-sm">
          {t('monitor.outside')}{' '}
          <span className="font-mono text-heading">
            {outsideNotes.length ? outsideNotes.map(noteName).join(' ') : '—'}
          </span>
        </p>
        <dl className="mt-3 grid grid-cols-3 gap-2 text-sm">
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
        <Notice tone="info" className="mt-3" icon={<Info size={16} aria-hidden />}>
          {t('monitor.cc7Note')}
        </Notice>
      </Panel>
    </div>
  )
}
