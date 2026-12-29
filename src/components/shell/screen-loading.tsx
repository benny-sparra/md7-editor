/**
 * A screen on its way: its knob from the nav turning over the header's platter grooves, in the
 * middle of the space the screen will fill. It is as tall as the window, so the footer starts below
 * it instead of being pushed down as the screen arrives.
 */
import { useTranslation } from 'react-i18next'

import { DetentKnob } from '@/components/ui/disc'
import { NAV_ROUTES, useRoute } from './route'

export function ScreenLoading() {
  const { t } = useTranslation()
  const [route] = useRoute()
  // A screen outside the nav takes the first knob.
  const position = Math.max((NAV_ROUTES as readonly string[]).indexOf(route), 0)
  return (
    <div className="min-h-svh">
      {/* What the header and nav leave of the window. */}
      <div className="flex h-[calc(100svh-14rem)] min-h-80 items-center justify-center">
        <p
          role="status"
          className="relative flex size-80 flex-col items-center justify-center gap-3 font-display text-2xl leading-none font-bold tracking-[0.03em] text-heading uppercase motion-safe:animate-loading"
        >
          <span aria-hidden className="absolute inset-0 chrome-grooves" />
          {/* Signal orange on every screen, whatever the screen's own tone. */}
          <DetentKnob
            position={position}
            detents={NAV_ROUTES.length}
            size={48}
            className="relative text-tone-card motion-safe:animate-platter"
          />
          <span className="relative">{t('app.loadingScreen')}</span>
        </p>
      </div>
    </div>
  )
}
