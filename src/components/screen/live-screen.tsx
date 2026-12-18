/**
 * The MD-7's own screen, mirrored over USB while the switch is on (sysex-sync.md §7). The picture
 * is drawn from the MD-7's own list of objects, or a canvas of its pixels on firmware without one; its text alternative is the screen state the MD-7 sends, and a change of mode, page
 * or highlighted row is announced. The guide beside it follows the MD-7's page.
 */
import { RotateCw } from 'lucide-react'
import { useEffect, useId, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'

import type { MonitorActions, MonitorState } from '@/hooks/use-monitor'
import { useScreenMirror } from '@/hooks/use-screen-mirror'
import { guidePageFor, type ScreenState } from '@/lib/screen/state'
import type { GuidePage } from '@/lib/screen/guide'
import { SCREEN_HEIGHT, SCREEN_WIDTH } from '@/lib/screen/tree'
import { errorMessage } from '@/components/messages'
import { ConnectMidiButton } from '@/components/shell/md7-link'
import { ScreenView } from '@/components/screen/screen-view'
import { Button, Notice } from '@/components/ui/controls'
import { Switch } from '@/components/ui/switch'

const MIRROR_KEY = 'md7.screenMirror'

function readMirror(): boolean {
  try {
    return globalThis.localStorage?.getItem(MIRROR_KEY) === 'on'
  } catch {
    return false
  }
}

function writeMirror(on: boolean) {
  try {
    globalThis.localStorage?.setItem(MIRROR_KEY, on ? 'on' : 'off')
  } catch {
    // A per-viewer convenience: without storage it is simply forgotten.
  }
}

/** Mode and page in words; numbers from newer firmware stay numbers. */
function useWhere() {
  const { t } = useTranslation()
  return (state: ScreenState) => ({
    mode:
      typeof state.mode === 'number'
        ? t('screen.live.unknownMode', { number: state.mode })
        : t(`screen.live.mode.${state.mode}`),
    page:
      typeof state.page === 'number'
        ? t('screen.live.unknownPage', { number: state.page })
        : t(`screen.live.page.${state.page}`),
  })
}

export function LiveScreen({
  monitor,
  onFollow,
}: {
  monitor: { state: MonitorState; actions: MonitorActions }
  /** The guide page that fits what the MD-7 now shows. */
  onFollow: (page: GuidePage) => void
}) {
  const { t } = useTranslation()
  const id = useId()
  const [on, setOn] = useState(readMirror)
  const canvas = useRef<HTMLCanvasElement>(null)
  const { status, error, state, tiles, tree, stats, retry } = useScreenMirror(
    on,
    monitor.state,
    canvas,
  )
  const where = useWhere()

  const turn = (next: boolean) => {
    setOn(next)
    writeMirror(next)
  }

  // Follows only when the MD-7 moves, so a page picked by hand stays until it does.
  const follow = state ? guidePageFor(state) : null
  const onFollowRef = useRef(onFollow)
  onFollowRef.current = onFollow
  useEffect(() => {
    if (follow) onFollowRef.current(follow)
  }, [follow])

  // What a screen reader hears: where the MD-7 is, and the highlighted line as it moves.
  const place = state ? where(state) : null
  const announcement = state
    ? state.row === null
      ? t('screen.live.where', place!)
      : t('screen.live.whereRow', { ...place!, row: state.row + 1 })
    : ''

  const pictureLabel = place
    ? t('screen.live.picture', { mode: place.mode, page: place.page })
    : t('screen.live.pictureWaiting')

  const statusText = () => {
    if (status === 'midi') {
      return monitor.state.error
        ? errorMessage(t, monitor.state.error)
        : t('screen.live.status.midi')
    }
    if (status === 'no-md7' || status === 'connecting' || status === 'unsupported') {
      return t(`screen.live.status.${status}`)
    }
    if (status === 'loading') return t('screen.live.status.loading')
    return null
  }
  const message = statusText()
  const failed = status === 'failed'
  const showing = status === 'loading' || status === 'ready'
  const offerConnect =
    status === 'midi' &&
    monitor.state.error !== 'midi.unsupported' &&
    monitor.state.error !== 'midi.insecure-context'

  return (
    <div className="flex flex-col gap-2 px-3 pt-3">
      <Switch label={t('screen.live.switch')} checked={on} onChange={turn} />
      <div id={`${id}-status`} role="status" className="empty:hidden">
        {message !== null && <Notice tone="info">{message}</Notice>}
      </div>
      {failed && (
        <Notice tone="error" role="alert">
          {errorMessage(t, error ?? 'unknown')}
        </Notice>
      )}
      {(offerConnect || status === 'unsupported' || failed) && (
        <div className="flex flex-wrap gap-2">
          {offerConnect && <ConnectMidiButton monitor={monitor} size="sm" />}
          {(status === 'unsupported' || failed) && (
            <Button size="sm" icon={<RotateCw size={14} aria-hidden />} onClick={retry}>
              {t('screen.live.retry')}
            </Button>
          )}
        </div>
      )}
      {showing && (
        <div className="flex max-w-xl flex-col gap-2">
          {/* Mounted while showing, so the first tiles have somewhere to land. */}
          {tree && (
            <div data-stats={stats ? JSON.stringify(stats) : undefined}>
              <ScreenView tree={tree} label={pictureLabel} />
            </div>
          )}
          <canvas
            hidden={!tiles || tree !== null}
            ref={canvas}
            width={SCREEN_WIDTH}
            height={SCREEN_HEIGHT}
            role="img"
            aria-label={pictureLabel}
            aria-describedby={`${id}-text`}
            // Counters for measuring the mirror on a unit; nothing reads them.
            data-stats={stats ? JSON.stringify(stats) : undefined}
            className="aspect-428/142 w-full rounded-sm border border-border-strong bg-black [image-rendering:pixelated]"
          />
          <div id={`${id}-text`}>
            {state && state.lines.length > 0 ? (
              <ul
                aria-label={t('screen.live.textHeading')}
                className="flex flex-wrap gap-x-3 gap-y-0.5 font-mono text-xs text-muted-foreground"
              >
                {state.lines.map((line, index) => (
                  <li key={index}>{line}</li>
                ))}
              </ul>
            ) : (
              <p className="text-xs text-muted-foreground">{t('screen.live.noText')}</p>
            )}
          </div>
        </div>
      )}
      <p aria-live="polite" className="sr-only">
        {showing ? announcement : ''}
      </p>
    </div>
  )
}
