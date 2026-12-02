/**
 * F5: the live monitor (docs/v1-spec.md §8) as a floating window: the MIDI input, the key bed as the
 * MD-7 plays it, and the counters. The message log opens from the footer.
 */
import { Info, RotateCcw, Usb } from 'lucide-react'
import { useId } from 'react'
import { useTranslation } from 'react-i18next'

import type { MonitorActions, MonitorState } from '@/hooks/use-monitor'
import { cn } from '@/lib/utils'
import { Md7Device, keyCapClass } from '@/components/device/md7-device'
import { errorMessage, kitKeyName, noteName } from '@/components/messages'
import { Button, Notice, inputClass } from '@/components/ui/controls'
import { FloatingWindow } from '@/components/shell/floating-window'

export function MonitorWindow({
  monitor,
  onClose,
}: {
  monitor: { state: MonitorState; actions: MonitorActions }
  onClose: () => void
}) {
  const { t } = useTranslation()
  const { state, actions } = monitor
  const portId = useId()
  const { heldNotes, outsideNotes, lastVelocity, channel, noteCount } = state.monitor

  return (
    <FloatingWindow
      title={t('monitor.title')}
      closeLabel={t('monitor.close')}
      onClose={onClose}
      width="w-[min(30rem,calc(100vw-1rem))]"
      placement="left-2 top-20 sm:left-6"
    >
      <div className="flex flex-col gap-3 p-3 text-sm">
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
        <Md7Device
          controls={false}
          label={t('monitor.keyBed')}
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
        <p>
          {t('monitor.outside')}{' '}
          <span className="font-mono text-heading">
            {outsideNotes.length ? outsideNotes.map(noteName).join(' ') : '—'}
          </span>
        </p>
        <dl className="grid grid-cols-[1fr_1fr_1fr_auto] items-end gap-2">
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
          <Button icon={<RotateCcw size={16} aria-hidden />} onClick={actions.reset}>
            {t('monitor.reset')}
          </Button>
        </dl>
        <Notice tone="info" icon={<Info size={16} aria-hidden />}>
          {t('monitor.cc7Note')}
        </Notice>
      </div>
    </FloatingWindow>
  )
}
