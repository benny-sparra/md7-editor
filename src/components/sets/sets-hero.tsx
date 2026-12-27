/**
 * Home's welcome: the MD-7, which plays the active Set's pads, beside the heading, over three steps:
 * learn the MD-7 in the "MD-7 Screen" window, build a Set, apply it to a card.
 */
import { HardDriveUpload, Monitor, Pause, Play, SlidersHorizontal } from 'lucide-react'
import { useCallback, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { useHeroPads } from '@/hooks/use-hero-pads'
import { useRovingFocus } from '@/hooks/use-roving-focus'
import type { SetController } from '@/hooks/use-set'
import { errorMessage, kitKeyName } from '@/components/messages'
import { Button } from '@/components/ui/controls'
import { IconButton } from '@/components/ui/icon-button'
import { ModeSignpost } from '@/components/ui/mode-signpost'
import { Toast, useDismissable } from '@/components/ui/toast'
import { Md7Stage, type Md7StageHandle } from './md7-stage'

const STEPS = [
  { key: 'learn', icon: Monitor },
  { key: 'build', icon: SlidersHorizontal },
  { key: 'apply', icon: HardDriveUpload },
] as const

export function SetsHero({ set, onOpenGuide }: { set: SetController; onOpenGuide: () => void }) {
  const { t } = useTranslation()
  const stage = useRef<Md7StageHandle>(null)
  const strike = useCallback((key: number) => stage.current?.strike(key), [])
  const { pads, playable, error, press, release, tap, label } = useHeroPads(set, strike)
  const [playerError, dismissError] = useDismissable(error)
  const [paused, setPaused] = useState(false)
  const [focused, setFocused] = useState<number | null>(null)
  const roving = useRovingFocus(pads.length)

  return (
    <section
      aria-labelledby="sets-title"
      className="overflow-hidden rounded-sm border border-border bg-surface"
    >
      {playerError && (
        <Toast tone="error" onDismiss={dismissError}>
          {errorMessage(t, playerError)}
        </Toast>
      )}
      <div className="relative md:h-95">
        <div className="pointer-events-none relative z-10 max-w-108 p-6 pb-3 md:p-8">
          <h2
            id="sets-title"
            className="font-display text-4xl leading-none font-bold text-wrap text-heading md:text-[2.75rem]"
          >
            {t('sets.hero.welcome')}
          </h2>
          <p className="mt-4 max-w-72 text-base text-heading">{t('sets.hero.lead')}</p>
          <p className="mt-4 max-w-72 text-sm text-muted-foreground">
            {playable.includes(true)
              ? t('sets.hero.play', { first: label(0), last: label(pads.length - 1) })
              : t('sets.hero.nothingToPlay')}
          </p>
        </div>
        <Md7Stage
          ref={stage}
          playable={playable}
          focused={focused}
          paused={paused}
          onPress={press}
          onRelease={release}
          className="relative h-64 w-full md:absolute md:inset-0 md:h-full"
        />
        {/* The grooves fade out behind the text. */}
        <div
          aria-hidden
          className="pointer-events-none absolute inset-y-0 left-0 w-[46%] bg-linear-to-r from-surface via-surface/80 to-surface/0 max-md:hidden"
        />
        {/* The drawing's pads as buttons, for the keyboard and assistive technology. The drawing
            shows which has focus. */}
        <div role="toolbar" aria-label={t('sets.hero.pads')} className="sr-only">
          {pads.map(({ key, displayName }) => {
            const item = roving.item(key)
            return (
              <button
                key={key}
                ref={item.ref}
                type="button"
                tabIndex={item.tabIndex}
                aria-disabled={!playable[key]}
                aria-keyshortcuts={label(key)}
                onFocus={() => {
                  item.onFocus()
                  setFocused(key)
                }}
                onBlur={() => {
                  setFocused(null)
                  release(key)
                }}
                onKeyDown={(event) => {
                  item.onKeyDown(event)
                  if (event.key !== 'Enter' && event.key !== ' ') return
                  // Pressed and let go like a pad, rather than clicked.
                  event.preventDefault()
                  if (!event.repeat) press(key)
                }}
                onKeyUp={(event) => {
                  if (event.key !== 'Enter' && event.key !== ' ') return
                  event.preventDefault()
                  release(key)
                }}
                onClick={() => tap(key)}
              >
                {t('kit.pad', { note: kitKeyName(key), name: displayName ?? t('kit.empty') })}
              </button>
            )
          })}
        </div>
        {/* Nothing sways with reduced motion, so there's nothing to pause. */}
        <div className="absolute right-3 bottom-3 z-10 motion-reduce:hidden md:top-3 md:bottom-auto">
          <IconButton
            variant="quiet"
            size="icon"
            label={paused ? t('sets.hero.resume') : t('sets.hero.pause')}
            icon={paused ? <Play size={16} aria-hidden /> : <Pause size={16} aria-hidden />}
            onClick={() => setPaused(!paused)}
          />
        </div>
      </div>
      <ol
        aria-label={t('sets.hero.steps')}
        className="grid border-t border-border max-md:divide-y max-md:divide-border md:grid-cols-3 md:divide-x md:divide-border"
      >
        {STEPS.map(({ key, icon: Icon }, index) => (
          <li key={key} className="flex flex-col gap-1 px-6 py-4 md:px-8">
            <span className="flex items-center gap-2 font-display text-sm font-bold tracking-[0.06em] text-heading uppercase">
              <span aria-hidden className="text-accent tabular-nums">
                {String(index + 1).padStart(2, '0')}
              </span>
              <Icon size={16} aria-hidden className="text-glow" />
              {t(`sets.hero.${key}`)}
            </span>
            <span className="text-sm text-muted-foreground">{t(`sets.hero.${key}Body`)}</span>
            {key === 'learn' && (
              <Button size="sm" className="mt-2 self-start" onClick={onOpenGuide}>
                {t('sets.hero.openScreen')}
              </Button>
            )}
            {key === 'build' && <ModeSignpost data="set" />}
          </li>
        ))}
      </ol>
    </section>
  )
}
