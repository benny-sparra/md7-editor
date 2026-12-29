/**
 * The "MD-7 Screen" window: the device's mode menu, and beside it the device's screen. With an MD-7
 * on USB it is the real one, live (sysex-sync.md §7): picking a mode switches the MD-7, and what is
 * drawn on Free Play, Drum Looper, MIDI / USB and Settings can be changed on it. Otherwise it is an example of the
 * chosen mode. "Show help" puts notes on either.
 *
 * The live picture is drawn from the MD-7's own list of objects, or from its pixels on firmware
 * without one. A change of its mode, page or highlighted row is announced.
 */
import { RotateCw, Undo2 } from 'lucide-react'
import { useEffect, useId, useState } from 'react'
import { useTranslation } from 'react-i18next'

import type { MonitorActions, MonitorState } from '@/hooks/use-monitor'
import { useScreenMirror } from '@/hooks/use-screen-mirror'
import type { SlotRecord } from '@/lib/card/types'
import type { DeviceErrorCode } from '@/lib/device/errors'
import {
  beatSamplerTree,
  demoTree,
  drumLooperTree,
  midiTree,
  sequencerTree,
  settingsTree,
  turntableTree,
} from '@/lib/screen/demo'
import type { GuidePage } from '@/lib/screen/guide'
import { deviceModeFor, guidePageFor, helpPageFor, type ScreenState } from '@/lib/screen/state'
import { cn } from '@/lib/utils'
import { FirmwareUpdateLink } from '@/components/gated/firmware-note'
import { errorMessage } from '@/components/messages'
import { FloatingWindow } from '@/components/shell/floating-window'
import { Button, Notice } from '@/components/ui/controls'
import { DetentKnob } from '@/components/ui/disc'
import { Switch } from '@/components/ui/switch'
import { DrumLooperScreen } from './drum-looper-controls'
import { FreePlayScreen } from './free-play-controls'
import { GuidedScreen } from './guided-screen'
import { ModeMenu } from './mode-menu'
import { RowScreen, type Leaving } from './row-controls'
import { ScreenView } from './screen-view'

const HELP_KEY = 'md7.screenHelp'

/** Off until it is turned on. */
function readHelp(): boolean {
  try {
    return globalThis.localStorage?.getItem(HELP_KEY) === 'on'
  } catch {
    return false
  }
}

function writeHelp(on: boolean) {
  try {
    globalThis.localStorage?.setItem(HELP_KEY, on ? 'on' : 'off')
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

export function ScreenMirrorWindow({
  monitor,
  slots,
  onClose,
}: {
  monitor: { state: MonitorState; actions: MonitorActions }
  /** The open set's user sounds. */
  slots: readonly SlotRecord[]
  onClose: () => void
}) {
  const { t } = useTranslation()
  const idBase = useId()
  const mirror = useScreenMirror(monitor.state)
  const { status, state, tree, stats } = mirror
  const where = useWhere()
  const [help, setHelp] = useState(readHelp)
  const [mode, setMode] = useState<GuidePage>('free-play')
  /** Looking at an example while the MD-7 shows something else, on firmware that can't switch. */
  const [browsing, setBrowsing] = useState(false)
  const [refusal, setRefusal] = useState<DeviceErrorCode | null>(null)
  /** Why the MD-7 left this computer, when that was asked for here. */
  const [leaving, setLeaving] = useState<Leaving | null>(null)
  const [examples] = useState(() => ({
    'free-play': demoTree(),
    'drum-looper': drumLooperTree(),
    'beat-sampler': beatSamplerTree(),
    sequencer: sequencerTree(),
    turntable: turntableTree(),
    midi: midiTree(),
    settings: settingsTree(),
  }))

  const connected = status === 'ready' && state !== null
  const pictured = connected && mirror.tiles
  const live = pictured && !browsing
  const follow = connected ? guidePageFor(state) : null

  // The menu goes where the MD-7 goes, and the picture is live again once it moves.
  useEffect(() => {
    setBrowsing(false)
    setRefusal(null)
    if (follow) setMode(follow)
    if (connected) setLeaving(null)
  }, [follow, connected])

  const choose = async (page: GuidePage) => {
    setRefusal(null)
    if (!connected) {
      setMode(page)
      return
    }
    if (page === follow) {
      backToLive()
      return
    }
    const refused = await mirror.switchMode(deviceModeFor(page))
    if (refused === 'device.unknown-command') {
      setMode(page)
      setBrowsing(true)
    }
    setRefusal(refused)
  }
  const backToLive = () => {
    setBrowsing(false)
    setRefusal(null)
    if (follow) setMode(follow)
  }

  const place = connected ? where(state) : null
  // What a screen reader hears: where the MD-7 is, and the highlighted line as it moves.
  const announcement = !place
    ? ''
    : state?.row == null
      ? t('screen.live.where', place)
      : t('screen.live.whereRow', { ...place, row: state.row + 1 })

  const message = () => {
    if (refusal === 'device.unknown-command') return t('screen.live.cantSwitch')
    if (refusal === 'device.busy') return t('screen.live.busy')
    // Before MIDI is asked for, the title bar says so.
    if (status === 'midi') return monitor.state.error && errorMessage(t, monitor.state.error)
    if (status === 'no-md7' && leaving) {
      return t(leaving === 'usbAudio' ? 'live.handedOver' : 'live.usbMidi.off')
    }
    return status === 'ready' || status === 'failed' ? null : t(`screen.live.status.${status}`)
  }
  const info = message()
  const outdated =
    refusal === 'device.unknown-command' || (refusal !== 'device.busy' && status === 'unsupported')
  const problem =
    status === 'failed'
      ? (mirror.error ?? 'unknown')
      : refusal !== 'device.unknown-command' && refusal !== 'device.busy'
        ? refusal
        : null
  const offerRetry = status === 'unsupported' || status === 'failed'

  const helpPage = live ? helpPageFor(state) : mode
  const picture = {
    tree: live ? tree : examples[mode],
    label:
      live && place
        ? t('screen.live.picture', place)
        : t('screen.guide.sample', { page: t(`screen.page.${mode}.title`) }),
    texts: live ? state.lines : undefined,
    canvas: live ? mirror.canvasRef : undefined,
  }

  return (
    <FloatingWindow
      title={t('screen.guide.title')}
      note={status === 'midi' && !monitor.state.error ? t('app.midi.off') : undefined}
      closeLabel={t('screen.guide.close')}
      onClose={onClose}
      width="w-[min(52rem,calc(100vw-1rem))]"
      placement="left-2 top-28 sm:left-6"
    >
      <div className="flex flex-col gap-3 p-3">
        <div
          className={cn(
            'flex flex-col gap-2',
            info === null && !problem && !offerRetry && 'sr-only',
          )}
        >
          <div role="status" className="empty:hidden">
            {info !== null && (
              <Notice tone="info">
                {info} {outdated && <FirmwareUpdateLink />}
              </Notice>
            )}
          </div>
          {problem && (
            <Notice tone="error" role="alert">
              {errorMessage(t, problem)}
            </Notice>
          )}
          {offerRetry && (
            <Button
              size="sm"
              className="self-start"
              icon={<RotateCw size={14} aria-hidden />}
              onClick={mirror.retry}
            >
              {t('screen.live.retry')}
            </Button>
          )}
        </div>
        <div className="flex flex-col items-start gap-3 md:flex-row">
          <div className="flex flex-col gap-2 max-md:w-full">
            <ModeMenu
              value={mode}
              onChange={(page) => void choose(page)}
              idBase={idBase}
              describedBy={live ? `${idBase}-switches` : undefined}
            />
            {live && (
              <p id={`${idBase}-switches`} className="sr-only">
                {t('screen.live.switches')}
              </p>
            )}
          </div>
          <div
            role="tabpanel"
            id={`${idBase}-panel`}
            aria-labelledby={`${idBase}-${mode}`}
            className="flex w-full min-w-0 flex-1 flex-col gap-2"
          >
            <div className="flex min-h-7 flex-wrap items-center justify-between gap-x-4 gap-y-1">
              <div className="flex items-center gap-3">
                <p className="flex items-center gap-1.5 text-sm font-medium text-heading">
                  {/* The nav's knob, turning slowly while the picture is live. */}
                  <DetentKnob
                    position={1}
                    className={
                      live
                        ? 'text-accent motion-safe:animate-platter-slow'
                        : 'text-muted-foreground'
                    }
                  />
                  {t(live ? 'screen.live.live' : 'screen.live.example')}
                </p>
                {pictured && browsing && (
                  <Button size="sm" icon={<Undo2 size={14} aria-hidden />} onClick={backToLive}>
                    {t('screen.live.back')}
                  </Button>
                )}
              </div>
              <Switch
                label={t('screen.guide.show')}
                checked={help}
                onChange={(on) => {
                  setHelp(on)
                  writeHelp(on)
                }}
              />
            </div>
            <div
              // Keyed, so each example arrives as the app's screens do.
              key={live ? 'live' : mode}
              className={cn(!live && 'motion-safe:animate-enter')}
              // Counters for measuring the mirror on a unit; nothing reads them.
              data-stats={live && stats ? JSON.stringify(stats) : undefined}
            >
              {help && helpPage ? (
                <GuidedScreen key={helpPage} page={helpPage} {...picture} />
              ) : live && tree && helpPage === 'free-play' ? (
                // The notes and the controls would cover the same things, so it is one or the other.
                <FreePlayScreen {...picture} tree={tree} monitor={monitor.state} slots={slots} />
              ) : live && tree && helpPage === 'drum-looper' ? (
                <DrumLooperScreen {...picture} tree={tree} monitor={monitor.state} slots={slots} />
              ) : live && tree && (helpPage === 'midi' || helpPage === 'settings') ? (
                <RowScreen
                  key={helpPage}
                  page={helpPage}
                  {...picture}
                  tree={tree}
                  monitor={monitor.state}
                  onLeaving={setLeaving}
                />
              ) : (
                <ScreenView {...picture} />
              )}
              {help && !helpPage && (
                <p className="mt-2 text-sm text-muted-foreground">{t('screen.guide.none')}</p>
              )}
            </div>
          </div>
        </div>
        <p aria-live="polite" className="sr-only">
          {announcement}
        </p>
      </div>
    </FloatingWindow>
  )
}
