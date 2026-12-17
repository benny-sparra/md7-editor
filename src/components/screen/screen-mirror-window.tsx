/**
 * The "Learn the MD-7" guide in a floating window: the device's mode menu, and beside it the
 * chosen mode's screen with notes on it. It needs no device, but with an MD-7 on USB it can show
 * the device's own screen above, and then follows the device's mode.
 */
import { useId, useState } from 'react'
import { useTranslation } from 'react-i18next'

import {
  beatSamplerTree,
  demoTree,
  drumLooperTree,
  midiTree,
  sequencerTree,
  settingsTree,
  turntableTree,
} from '@/lib/screen/demo'
import type { MonitorActions, MonitorState } from '@/hooks/use-monitor'
import type { GuidePage } from '@/lib/screen/guide'
import { FloatingWindow } from '@/components/shell/floating-window'
import { GuidedScreen } from './guided-screen'
import { LiveScreen } from './live-screen'
import { ModeMenu } from './mode-menu'

export function ScreenMirrorWindow({
  monitor,
  onClose,
}: {
  monitor: { state: MonitorState; actions: MonitorActions }
  onClose: () => void
}) {
  const { t } = useTranslation()
  const idBase = useId()
  const [mode, setMode] = useState<GuidePage>('free-play')
  const [samples] = useState(() => ({
    'free-play': demoTree(),
    'drum-looper': drumLooperTree(),
    'beat-sampler': beatSamplerTree(),
    sequencer: sequencerTree(),
    turntable: turntableTree(),
    midi: midiTree(),
    settings: settingsTree(),
  }))

  return (
    <FloatingWindow
      title={t('screen.guide.title')}
      closeLabel={t('screen.guide.close')}
      onClose={onClose}
      width="w-[min(52rem,calc(100vw-1rem))]"
      placement="left-2 top-28 sm:left-6"
    >
      <LiveScreen monitor={monitor} onFollow={setMode} />
      <div className="flex flex-col items-start gap-3 p-3 md:flex-row">
        <ModeMenu value={mode} onChange={setMode} idBase={idBase} />
        <div
          role="tabpanel"
          id={`${idBase}-panel`}
          aria-labelledby={`${idBase}-${mode}`}
          className="w-full min-w-0 flex-1"
        >
          {/* Keyed, so each mode arrives as the app's screens do. */}
          <div key={mode} className="motion-safe:animate-enter">
            <GuidedScreen
              tree={samples[mode]}
              page={mode}
              label={t('screen.guide.sample', { page: t(`screen.page.${mode}.title`) })}
            />
          </div>
        </div>
      </div>
    </FloatingWindow>
  )
}
