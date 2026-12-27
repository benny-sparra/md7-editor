/**
 * The MIDI strip at the end of the nav's row: the MD-7 link's state, or a button while pressing one helps.
 * Before MIDI access is granted that is Connect MIDI; once it is refused, a way to the settings
 * that explain it. With access granted the MD-7 is picked up as soon as it is plugged in, so until
 * then the state is a button to the settings, which say how to connect it.
 */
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
  const offerHelp = access === 'ready' && !connected

  // Connecting replaces the pressed button with the state, so focus moves there with it.
  const statusRef = useRef<HTMLSpanElement>(null)
  const helpRef = useRef<HTMLButtonElement>(null)
  const pressed = useRef(false)
  useEffect(() => {
    if (offerConnect || !pressed.current || access === 'requesting') return
    pressed.current = false
    // Not if the user has moved on while the browser was asking.
    if (document.activeElement === document.body) {
      ;(helpRef.current ?? statusRef.current)?.focus()
    }
  }, [offerConnect, access])

  return (
    // As high as the button it can hold, so connecting doesn't move anything.
    <div className="flex h-6 w-full items-center text-sm" aria-live="polite">
      {offerConnect ? (
        <>
          <ConnectMidiButton
            monitor={monitor}
            size="sm"
            hideIcon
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
      ) : offerHelp ? (
        <>
          <Button
            ref={helpRef}
            size="sm"
            className="w-full justify-center"
            aria-haspopup="dialog"
            aria-describedby={hintId}
            title={t('app.midi.helpHint')}
            onClick={onShowSettings}
          >
            {t(`app.midi.${connection}`)}
          </Button>
          <span id={hintId} hidden>
            {t('app.midi.helpHint')}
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
