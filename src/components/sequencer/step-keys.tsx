/**
 * The MD-7's 13 keys, for the chosen step: lit keys play on it, and pressing one adds or removes
 * its note, as it does on a stopped MD-7. The computer keyboard's letters work the same keys.
 */
import { Eraser } from 'lucide-react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'

import { KeyBed } from '@/components/kit/key-bed'
import { kitKeyName } from '@/components/messages'
import { Button } from '@/components/ui/controls'
import { keyCapClass } from '@/components/device/md7-device'
import { useComputerKeys } from '@/hooks/use-computer-keys'
import { stepsPerBar, type Song } from '@/lib/sequencer/song'
import { cn } from '@/lib/utils'
import { trackColour, type StepPosition } from './track-strips'

export function StepKeys({
  song,
  at,
  onToggle,
  onClear,
}: {
  song: Song
  at: StepPosition
  onToggle: (key: number) => void
  onClear: () => void
}) {
  const { t } = useTranslation()
  const [stop, setStop] = useState(0)
  const [typed, setTyped] = useState('')
  const beats = stepsPerBar(song)
  const on = new Set(
    song.tracks[at.track].events.filter(({ step }) => step === at.step).map(({ key }) => key),
  )
  // Typing changes a key that isn't focused, so it is announced.
  const { label } = useComputerKeys((key) => {
    onToggle(key)
    setTyped(t(on.has(key) ? 'sequencer.removed' : 'sequencer.added', { key: kitKeyName(key) }))
  })
  const place = {
    track: at.track + 1,
    bar: Math.floor(at.step / beats) + 1,
    step: (at.step % beats) + 1,
  }

  return (
    <div className={cn('min-w-0', trackColour(song, at.track))}>
      <KeyBed
        label={t('sequencer.keys', place)}
        navigable
        renderKey={(key, black) => {
          const lit = on.has(key)
          return (
            <button
              type="button"
              data-key={key}
              tabIndex={key === stop ? 0 : -1}
              aria-pressed={lit}
              aria-label={kitKeyName(key)}
              onFocus={() => setStop(key)}
              onClick={() => onToggle(key)}
              className={cn(
                'flex h-16 min-w-0 flex-1 flex-col items-center justify-between py-1.5 font-mono text-xs focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-glow',
                lit ? 'key-cap-lit key-dish [--key-lit:var(--track)]' : keyCapClass(black, false),
              )}
            >
              <span>{kitKeyName(key)}</span>
              <span aria-hidden>{label(key)}</span>
            </button>
          )
        }}
        screen={
          <div className="flex w-full min-w-0 flex-col justify-center rounded-sm border border-seq-cell-edge bg-seq-screen px-3 font-mono text-xs">
            <p className="truncate text-seq-ink-muted">{t('sequencer.place', place)}</p>
            <p className="truncate text-sm text-(--track)">
              {[...on]
                .toSorted((a, b) => a - b)
                .map(kitKeyName)
                .join(' ') || t('sequencer.noNotes')}
            </p>
          </div>
        }
        fnKey={
          <Button
            className="h-16 w-full min-w-0 justify-center px-1"
            title={t('sequencer.clear')}
            disabled={on.size === 0}
            onClick={onClear}
          >
            <Eraser size={16} aria-hidden className="shrink-0 sm:hidden" />
            <span className="sr-only sm:not-sr-only">{t('sequencer.clear')}</span>
          </Button>
        }
      />
      <p role="status" className="sr-only">
        {typed}
      </p>
    </div>
  )
}
