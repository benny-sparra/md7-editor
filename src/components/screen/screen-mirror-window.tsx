/**
 * The MD-7's screen, mirrored from Board A's USB console and drawn larger, with help for the page
 * it shows. On the emulator it shows a sample page.
 */
import { Pause, Play, Plug, Unplug } from 'lucide-react'
import { useId, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { useScreenMirror } from '@/hooks/use-screen-mirror'
import { useDevice } from '@/lib/device/device-provider'
import { demoOpener } from '@/lib/screen/demo'
import { webSerial, webSerialOpener } from '@/lib/screen/link'
import { Button, Notice } from '@/components/ui/controls'
import { FloatingWindow } from '@/components/shell/floating-window'
import { ScreenControls } from './screen-controls'
import { ScreenHelp } from './screen-help'
import { ScreenView } from './screen-view'

export function ScreenMirrorWindow({ onClose }: { onClose: () => void }) {
  const { t } = useTranslation()
  const device = useDevice()
  const emulated = device.kind === 'emulated'
  const [opener] = useState(() => (emulated ? demoOpener : webSerialOpener()))
  const supported = emulated || webSerial() !== null
  const { state, connect, disconnect, pause, resume, press } = useScreenMirror(opener)
  const { status, error, tree, page } = state
  const connected = status === 'live' || status === 'paused'
  const reasonId = useId()

  return (
    <FloatingWindow
      title={t('screen.window')}
      closeLabel={t('screen.close')}
      onClose={onClose}
      width="w-[min(48rem,calc(100vw-1rem))]"
      placement="left-2 top-28 sm:left-6"
    >
      <div className="flex flex-col gap-3 p-3">
        {tree ? (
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
      </div>
    </FloatingWindow>
  )
}
