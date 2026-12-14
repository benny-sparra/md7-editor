/**
 * The MD-7's MIDI link (docs/v1-spec.md §8), in the editor settings: why MIDI was refused and
 * trying again, or the input and whether the MD-7 is heard. Asking the first time is the header's
 * job. The kit's keys light as the MD-7 plays them.
 */
import { Usb } from 'lucide-react'
import { useId } from 'react'
import { useTranslation } from 'react-i18next'

import type { MonitorActions, MonitorState } from '@/hooks/use-monitor'
import { cn } from '@/lib/utils'
import { errorMessage } from '@/components/messages'
import { Button, Notice, inputClass, type ButtonProps } from '@/components/ui/controls'
import { DiscIcon } from '@/components/ui/disc'

/**
 * Asks for MIDI access, in the settings and in the header. While the browser is asking it stays
 * focusable (`aria-disabled`, not `disabled`) and says what it is waiting for.
 */
export function ConnectMidiButton({
  monitor,
  onClick,
  hideIcon,
  ...props
}: Omit<ButtonProps, 'variant' | 'icon' | 'children'> & {
  monitor: { state: MonitorState; actions: MonitorActions }
  hideIcon?: boolean
}) {
  const { t } = useTranslation()
  const requesting = monitor.state.access === 'requesting'
  const small = props.size === 'sm'

  return (
    <Button
      {...props}
      variant="primary"
      icon={
        hideIcon ? null : requesting ? (
          <DiscIcon size={props.size === 'sm' ? 14 : undefined} turning />
        ) : (
          <Usb size={props.size === 'sm' ? 14 : 16} aria-hidden />
        )
      }
      // In the header the visible word is just "Connect", under the box's MIDI heading.
      aria-label={small && !requesting ? t('monitor.connect') : undefined}
      aria-disabled={requesting || undefined}
      onClick={(event) => {
        if (requesting) return
        onClick?.(event)
        void monitor.actions.connect()
      }}
    >
      {/* The small button sits in the header's narrow MIDI box, so it says less. */}
      {requesting
        ? t(small ? 'app.midi.waiting' : 'monitor.connecting')
        : t(small ? 'app.midi.connect' : 'monitor.connect')}
    </Button>
  )
}

export function Md7Link({
  monitor,
}: {
  monitor: { state: MonitorState; actions: MonitorActions }
}) {
  const { t } = useTranslation()
  const { state, actions } = monitor
  const portId = useId()

  return (
    <div className="flex flex-col gap-2.5 text-sm">
      {state.access !== 'ready' ? (
        <div className="flex flex-col items-start gap-2">
          {state.error && (
            <Notice tone="error" role="alert">
              {errorMessage(t, state.error)}
            </Notice>
          )}
          <ConnectMidiButton monitor={monitor} />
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
          {state.connection !== 'connected' && (
            <>
              <ol
                aria-label={t('monitor.help.steps')}
                className="flex list-decimal flex-col gap-1 pl-5"
              >
                <li>{t('monitor.help.cable')}</li>
                <li>{t('monitor.help.mode')}</li>
                <li>{t('monitor.help.usb')}</li>
              </ol>
              <p className="text-muted-foreground">{t('monitor.help.bluetooth')}</p>
            </>
          )}
        </div>
      )}
    </div>
  )
}
