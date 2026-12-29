/**
 * Home's welcome: the heading across the top, over three steps (learn the MD-7 in the "MD-7 Screen"
 * window, build a Set, apply it to a card) beside the MD-7, which plays the active Set's pads.
 * Nothing on screen says the pads play: finding that out is meant as a surprise, and the first press
 * then brings up the computer keys that play them.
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
  const floor = useRef<HTMLCanvasElement>(null)
  const strike = useCallback(
    (key: number, showLetters: boolean) => stage.current?.strike(key, showLetters),
    [],
  )
  const { pads, playable, error, press, release, tap, label } = useHeroPads(set, strike)
  const [playerError, dismissError] = useDismissable(error)
  const [paused, setPaused] = useState(false)
  const [focused, setFocused] = useState<number | null>(null)
  const roving = useRovingFocus(pads.length)

  return (
    <section
      aria-labelledby="sets-title"
      className="relative isolate overflow-hidden rounded-sm border border-border bg-surface"
    >
      {/* The grooves under the MD-7 run on behind the heading and the steps, whose veils keep their
          text readable as a struck pad's light passes. */}
      <canvas
        ref={floor}
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 -z-10 block size-full"
      />
      {playerError && (
        <Toast tone="error" onDismiss={dismissError}>
          {errorMessage(t, playerError)}
        </Toast>
      )}
      <div className="border-b border-border bg-surface/50 p-6 md:px-8">
        <h2
          id="sets-title"
          className="font-display text-3xl leading-none font-bold text-wrap text-heading min-[22.5rem]:text-4xl md:text-[2.75rem]"
        >
          {t('sets.hero.welcome')}
        </h2>
      </div>
      {/* On a phone the MD-7 comes first, over the steps. */}
      <div className="flex flex-col-reverse md:grid md:grid-cols-[21.25rem_1fr]">
        <ol
          aria-label={t('sets.hero.steps')}
          className="flex flex-col divide-y divide-border border-border bg-surface/65 max-md:border-t md:border-r"
        >
          {STEPS.map(({ key, icon: Icon }, index) => (
            <li key={key} className="flex grow flex-col justify-center gap-1 px-6 py-4 md:pl-8">
              <span className="flex items-center gap-2 font-display text-sm font-bold tracking-[0.06em] text-heading uppercase">
                <span aria-hidden className="text-glow tabular-nums">
                  {String(index + 1).padStart(2, '0')}
                </span>
                <Icon size={16} aria-hidden className="text-glow" />
                {t(`sets.hero.${key}`)}
              </span>
              <span className="text-sm text-foreground">{t(`sets.hero.${key}Body`)}</span>
              {key === 'learn' && (
                <Button size="sm" className="mt-2 self-start" onClick={onOpenGuide}>
                  {t('sets.hero.openScreen')}
                </Button>
              )}
              {key === 'build' && <ModeSignpost data="set" />}
            </li>
          ))}
        </ol>
        <div className="relative h-64 md:h-auto md:min-h-95">
          <Md7Stage
            ref={stage}
            floorRef={floor}
            playable={playable}
            letters={pads.map((pad) => label(pad.key))}
            focused={focused}
            paused={paused}
            onPress={(key, byTouch) => press(key, !byTouch)}
            onRelease={release}
            className="absolute inset-0"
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
      </div>
    </section>
  )
}
