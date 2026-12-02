/** F5: the live monitor (docs/v1-spec.md §8): port picker, live key bed and message log. */
import { Info, RotateCcw, Usb } from 'lucide-react'
import { useId } from 'react'
import { useTranslation } from 'react-i18next'

import type { MonitorActions, MonitorState } from '@/hooks/use-monitor'
import type { MidiEvent } from '@/lib/midi/parse'
import { cn } from '@/lib/utils'
import { KeyBed } from '@/components/kit/key-bed'
import { errorMessage, kitKeyName, noteName } from '@/components/messages'
import { Button, Notice, Panel, inputClass, labelClass } from '@/components/ui/controls'

/** How many log rows to draw; the hook keeps more. */
const LOG_ROWS = 60

const hex = (bytes: readonly number[]) =>
  bytes.map((byte) => byte.toString(16).toUpperCase().padStart(2, '0')).join(' ')

function useDescribe() {
  const { t } = useTranslation()
  return (event: MidiEvent): string => {
    switch (event.type) {
      case 'note-on':
        return t('monitor.event.noteOn', { note: noteName(event.note), velocity: event.velocity })
      case 'note-off':
        return t('monitor.event.noteOff', { note: noteName(event.note) })
      case 'cc':
        return event.mirrorOf === undefined
          ? t('monitor.event.cc', { controller: event.controller, value: event.value })
          : t('monitor.event.mirror', { note: noteName(event.mirrorOf), value: event.value })
      case 'other':
        return t('monitor.event.other')
    }
  }
}

export function MonitorScreen({
  monitor,
}: {
  monitor: { state: MonitorState; actions: MonitorActions }
}) {
  const { t } = useTranslation()
  const { state, actions } = monitor
  const describe = useDescribe()
  const portId = useId()
  const { heldNotes, outsideNotes, lastVelocity, channel, noteCount, log } = state.monitor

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
        <KeyBed
          label={t('monitor.keyBed')}
          className="max-w-xl"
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
                  'flex h-14 w-full items-end justify-center border pb-1 text-xs',
                  held ? 'border-accent bg-accent text-heading' : 'border-border',
                  !held && (black ? 'bg-background' : 'bg-surface-foreground/10'),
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

      <Panel title={t('monitor.log')} labelledBy={`${portId}-log`}>
        {log.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t('monitor.logEmpty')}</p>
        ) : (
          <div className="max-h-80 overflow-y-auto border border-border">
            <table className="w-full text-left text-sm">
              <caption className="sr-only">{t('monitor.log')}</caption>
              <thead className="sticky top-0 bg-background text-xs text-muted-foreground">
                <tr>
                  <th scope="col" className="px-2 py-1">
                    {t('monitor.col.channel')}
                  </th>
                  <th scope="col" className="px-2 py-1">
                    {t('monitor.col.message')}
                  </th>
                  <th scope="col" className="px-2 py-1">
                    {t('monitor.col.bytes')}
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border font-mono text-xs">
                {log
                  .slice(-LOG_ROWS)
                  .toReversed()
                  .map(({ id, event }) => (
                    <tr key={id}>
                      <td className="px-2 py-1">{event.type === 'other' ? '—' : event.channel}</td>
                      <td className="px-2 py-1 font-sans text-sm text-heading">
                        {describe(event)}
                      </td>
                      <td className="px-2 py-1">{hex(event.bytes)}</td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
        )}
      </Panel>
    </div>
  )
}
