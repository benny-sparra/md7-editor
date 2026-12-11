/**
 * The "Learn the MD-7" guide in a floating window: a sample page of the MD-7's screen with notes
 * on it. It needs no device.
 */
import { useState } from 'react'
import { useTranslation } from 'react-i18next'

import { demoTree } from '@/lib/screen/demo'
import { FloatingWindow } from '@/components/shell/floating-window'
import { GuidedScreen } from './guided-screen'

export function ScreenMirrorWindow({ onClose }: { onClose: () => void }) {
  const { t } = useTranslation()
  const [sample] = useState(demoTree)

  return (
    <FloatingWindow
      title={t('screen.guide.title')}
      closeLabel={t('screen.guide.close')}
      onClose={onClose}
      width="w-[min(64rem,calc(100vw-1rem))]"
      placement="left-2 top-28 sm:left-6"
    >
      <div className="flex flex-col gap-3 p-3">
        <p className="text-sm text-foreground">{t('screen.guide.intro')}</p>
        <GuidedScreen
          tree={sample}
          page="free-play"
          label={t('screen.guide.sample', { page: t('screen.page.free-play.title') })}
        />
        <p className="text-xs text-muted-foreground">{t('screen.guide.caveat')}</p>
      </div>
    </FloatingWindow>
  )
}
