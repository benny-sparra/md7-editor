/**
 * The MD-7's screen, mirrored from Board A's USB console and drawn larger, with help for the page
 * it shows. On the emulator it shows a sample page. A second tab, "Learn the MD-7", shows a sample
 * page with notes on it and needs no device; the live screen can show the same notes.
 */
import { ListOrdered, Pause, Play, Plug, Unplug } from 'lucide-react'
import { useId, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { useScreenMirror } from '@/hooks/use-screen-mirror'
import { useDevice } from '@/lib/device/device-provider'
import { demoOpener, demoTree } from '@/lib/screen/demo'
import { hasGuide } from '@/lib/screen/guide'
import { webSerial, webSerialOpener } from '@/lib/screen/link'
import { cn } from '@/lib/utils'
import { Button, Notice } from '@/components/ui/controls'
import { FloatingWindow } from '@/components/shell/floating-window'
import { ViewTabs } from '@/components/ui/view-tabs'
import { GuidedScreen } from './guided-screen'
import { ScreenControls } from './screen-controls'
import { ScreenHelp } from './screen-help'
import { ScreenView } from './screen-view'

export type ScreenWindowView = 'live' | 'learn'

export function ScreenMirrorWindow({
  view,
  onViewChange,
  onClose,
}: {
  view: ScreenWindowView
  onViewChange: (view: ScreenWindowView) => void
  onClose: () => void
}) {
  const { t } = useTranslation()
  const device = useDevice()
  const emulated = device.kind === 'emulated'
  const [opener] = useState(() => (emulated ? demoOpener : webSerialOpener()))
  const supported = emulated || webSerial() !== null
  const { state, connect, disconnect, pause, resume, press } = useScreenMirror(opener)
  const { status, error, tree, page } = state
  const connected = status === 'live' || status === 'paused'
  const reasonId = useId()
  const tabsId = useId()
  const [showNotes, setShowNotes] = useState(false)
  const [sample] = useState(demoTree)
  const notesPage = connected && hasGuide(page) ? page : null
  const notes = showNotes ? notesPage : null
  const wide = view === 'learn' || notes !== null

  return (
    <FloatingWindow
      title={t('screen.window')}
      closeLabel={t('screen.close')}
      onClose={onClose}
      width={wide ? 'w-[min(64rem,calc(100vw-1rem))]' : 'w-[min(48rem,calc(100vw-1rem))]'}
      placement="left-2 top-28 sm:left-6"
    >
      <div className="flex flex-col gap-3 p-3">
        <ViewTabs
          label={t('screen.views')}
          items={[
            { id: 'live', label: t('screen.live') },
            { id: 'learn', label: t('screen.guide.tab') },
          ]}
          value={view}
          onChange={onViewChange}
          idBase={tabsId}
        />
        <div
          role="tabpanel"
          id={`${tabsId}-learn-panel`}
          aria-labelledby={`${tabsId}-learn`}
          hidden={view !== 'learn'}
          className={cn('flex-col gap-3', view === 'learn' && 'flex')}
        >
          {view === 'learn' && (
            <>
              <p className="text-sm text-foreground">{t('screen.guide.intro')}</p>
              <GuidedScreen
                tree={sample}
                page="free-play"
                label={t('screen.guide.sample', { page: t('screen.page.free-play.title') })}
              />
              <p className="text-xs text-muted-foreground">{t('screen.helpCaveat')}</p>
            </>
          )}
        </div>
        <div
          role="tabpanel"
          id={`${tabsId}-live-panel`}
          aria-labelledby={`${tabsId}-live`}
          hidden={view !== 'live'}
          className={cn('flex-col gap-3', view === 'live' && 'flex')}
        >
          {view === 'live' && (
            <>
              {tree && notes ? (
                <GuidedScreen tree={tree} page={notes} />
              ) : tree ? (
                <ScreenView tree={tree} page={page} dimmed={!connected} />
              ) : (
                <div className="flex flex-col gap-2 text-sm text-foreground">
                  <p>{t('screen.intro')}</p>
                  {emulated ? (
                    <p>{t('screen.demo')}</p>
                  ) : (
                    <>
                      <p>{t('screen.cable')}</p>
                      <p className="text-muted-foreground">{t('screen.pickPort')}</p>
                    </>
                  )}
                </div>
              )}

              <div className="flex flex-wrap items-center gap-2">
                <p role="status" className="mr-auto text-sm text-muted-foreground">
                  {t(`screen.status.${status}`)}
                </p>
                {connected ? (
                  <>
                    {notesPage && (
                      <Button
                        icon={<ListOrdered size={16} aria-hidden />}
                        aria-pressed={showNotes}
                        onClick={() => setShowNotes(!showNotes)}
                      >
                        {t('screen.guide.showNotes')}
                      </Button>
                    )}
                    <Button
                      icon={
                        status === 'paused' ? (
                          <Play size={16} aria-hidden />
                        ) : (
                          <Pause size={16} aria-hidden />
                        )
                      }
                      onClick={status === 'paused' ? resume : pause}
                    >
                      {status === 'paused' ? t('screen.resume') : t('screen.pause')}
                    </Button>
                    <Button icon={<Unplug size={16} aria-hidden />} onClick={disconnect}>
                      {t('screen.disconnect')}
                    </Button>
                  </>
                ) : (
                  <Button
                    variant="primary"
                    icon={<Plug size={16} aria-hidden />}
                    disabled={!supported || status === 'connecting'}
                    aria-describedby={supported ? undefined : reasonId}
                    onClick={connect}
                  >
                    {t('screen.connect')}
                  </Button>
                )}
              </div>

              {!supported && (
                <Notice id={reasonId} tone="warning">
                  {t('screen.error.unsupported')}
                </Notice>
              )}
              {error && (
                <Notice tone="error" role="alert">
                  {t(`screen.error.${error}`)}
                </Notice>
              )}

              {connected && <ScreenControls page={page} press={press} />}

              {tree && <ScreenHelp page={page} />}

              <p className="text-xs text-muted-foreground">{t('screen.experimental')}</p>
            </>
          )}
        </div>
      </div>
    </FloatingWindow>
  )
}
