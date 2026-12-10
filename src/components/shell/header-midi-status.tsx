/**
 * The line under the app's name: the MD-7 link's state, or a button while pressing one can help.
 * Before MIDI access is granted that is Connect MIDI; once it is refused, a way to the settings
 * that explain it. With access granted the MD-7 is picked up as soon as it is plugged in, so
 * there is only the state to report.
 */
import { Usb } from 'lucide-react'
import { useEffect, useId, useRef } from 'react'
import { useTranslation } from 'react-i18next'

import type { MonitorActions, MonitorState } from '@/hooks/use-monitor'
import { ConnectMidiButton } from '@/components/shell/md7-link'
import { Button } from '@/components/ui/controls'
import { DiscIcon } from '@/components/ui/disc'

export function HeaderMidiStatus({
  monitor,
  onShowSettings,
}: {
  monitor: { state: MonitorState; actions: MonitorActions }
  onShowSettings: () => void
}) {
  const { t } = useTranslation()
  const hintId = useId()
  const { access, error, connection } = monitor.state
  const connected = connection === 'connected'
  const unavailable = error === 'midi.unsupported' || error === 'midi.insecure-context'
  const blocked = error === 'midi.permission-denied'
  const offerConnect = access !== 'ready' && !unavailable && !blocked

  // Connecting replaces the pressed button with the state, so focus moves there with it.
  const statusRef = useRef<HTMLSpanElement>(null)
  const pressed = useRef(false)
  useEffect(() => {
    if (offerConnect || !pressed.current || access === 'requesting') return
    pressed.current = false
    // Not if the user has moved on while the browser was asking.
    if (document.activeElement === document.body) statusRef.current?.focus()
  }, [offerConnect, access])

  return (
    // As high as the text it can hold, so a button doesn't make the header taller.
    <div className="flex h-5 items-center text-sm" aria-live="polite">
      {offerConnect ? (
        <>
          <ConnectMidiButton
            monitor={monitor}
            size="sm"
            className="w-full justify-center"
            aria-describedby={hintId}
            title={t('monitor.connectIntro')}
            onClick={() => {
              pressed.current = true
            }}
          />
          <span id={hintId} hidden>
            {t('monitor.connectIntro')}
          </span>
        </>
      ) : blocked ? (
        <>
          <Button
            size="sm"
            className="w-full justify-center"
            icon={<Usb size={14} aria-hidden />}
            aria-haspopup="dialog"
            aria-describedby={hintId}
            title={t('app.midi.blockedHint')}
            onClick={onShowSettings}
          >
            {t('app.midi.blocked')}
          </Button>
          <span id={hintId} hidden>
            {t('app.midi.blockedHint')}
          </span>
        </>
      ) : (
        <span ref={statusRef} tabIndex={-1} className="flex items-center gap-2">
          <DiscIcon
            size={14}
            turning={connected}
            slow
            muted={!connected}
            className={connected ? 'text-glow' : 'text-chrome-ink-muted'}
          />
          <span className={connected ? 'text-glow' : 'text-chrome-ink-muted'}>
            {unavailable ? t('app.midi.unavailable') : t(`app.midi.${connection}`)}
          </span>
        </span>
      )}
    </div>
  )
}
