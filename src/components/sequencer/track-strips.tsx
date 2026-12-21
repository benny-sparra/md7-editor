/**
 * The sequencer's four tracks as the MD-7's own screen lays them out (md7_display
 * `main/ui/ui_sequencer_mode.c`): a row each, its badge and settings on the left and its steps on
 * the right, in the track's colour. Each step also shows its notes, higher ones nearer the top.
 *
 * The steps are one tab stop. Left and Right move by a step, Up and Down by a track, Page Up and
 * Page Down by a bar, Home and End to the ends of the bar; Delete empties the step.
 */
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { useLayoutEffect, useRef, type KeyboardEvent } from 'react'
import { useTranslation } from 'react-i18next'

import { kitKeyName } from '@/components/messages'
import { Button } from '@/components/ui/controls'
import { heldSteps } from '@/lib/sequencer/edit'
import {
  SEQ_KEYS,
  TIME_SIGNATURES,
  loopSteps,
  stepsPerBar,
  type SeqEvent,
  type SeqTrack,
  type Song,
} from '@/lib/sequencer/song'
import { cn } from '@/lib/utils'

/** About how many steps show at once, in whole bars. */
const PAGE_STEPS = 16
/** Each track's colour, as `--track`; a muted one drains to grey, as on the device. */
const TRACK_COLOUR = [
  '[--track:var(--color-seq-1)]',
  '[--track:var(--color-seq-2)]',
  '[--track:var(--color-seq-3)]',
  '[--track:var(--color-seq-4)]',
]
export const trackColour = (song: Song, track: number) =>
  song.tracks[track].muted ? '[--track:var(--color-seq-muted)]' : TRACK_COLOUR[track]

export interface StepPosition {
  track: number
  step: number
}

/** The notes heard on each step: the ones that start there, and the ones still held. */
function notesByStep(song: Song, track: number) {
  const loop = loopSteps(song, track)
  const steps = Array.from({ length: loop }, () => ({
    starts: [] as SeqEvent[],
    held: [] as number[],
  }))
  for (const event of song.tracks[track].events) {
    steps[event.step]?.starts.push(event)
    const end = Math.min(event.step + heldSteps(song, event), loop)
    for (let step = event.step + 1; step < end; step++) steps[step].held.push(event.key)
  }
  return steps
}

/** N, S or D: what the track plays, as on the device. */
function trackLetter({ type, kit }: SeqTrack) {
  if (type === 'notes') return 'N'
  const sounds = kit.filter((sound) => sound.kind !== 'none')
  return sounds.length > 0 && sounds.every((sound) => sound.kind === 'drum') ? 'D' : 'S'
}

function Mark({ keyIndex, className }: { keyIndex: number; className: string }) {
  return (
    <span
      className={cn('absolute right-0 h-[3px]', className)}
      style={{ top: `calc((100% - 3px) * ${1 - keyIndex / (SEQ_KEYS - 1)})` }}
    />
  )
}

export function TrackStrips({
  song,
  at,
  onMove,
  onClear,
}: {
  song: Song
  at: StepPosition
  onMove: (to: StepPosition) => void
  onClear: () => void
}) {
  const { t } = useTranslation()
  const gridRef = useRef<HTMLDivElement>(null)
  const moved = useRef(false)

  const beats = stepsPerBar(song)
  const loop = loopSteps(song, at.track)
  const longest = Math.max(...song.tracks.map((_, track) => loopSteps(song, track)))
  const pageSteps = Math.max(1, Math.floor(PAGE_STEPS / beats)) * beats
  const first = Math.floor(at.step / pageSteps) * pageSteps
  const page = Array.from({ length: pageSteps }, (_, i) => first + i)
  const pageEnd = Math.min(first + pageSteps, longest)
  const { unit } = TIME_SIGNATURES[song.timeSignature]

  // The step to focus may only exist once its page has rendered.
  useLayoutEffect(() => {
    if (!moved.current) return
    moved.current = false
    gridRef.current?.querySelector<HTMLElement>('button[tabindex="0"]')?.focus()
  }, [at])

  const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (event.altKey || event.ctrlKey || event.metaKey) return
    if (event.key === 'Delete' || event.key === 'Backspace') {
      event.preventDefault()
      onClear()
      return
    }
    const { track, step } = at
    const barStart = step - (step % beats)
    const to = {
      ArrowLeft: { track, step: step - 1 },
      ArrowRight: { track, step: step + 1 },
      ArrowUp: { track: track - 1, step },
      ArrowDown: { track: track + 1, step },
      Home: { track, step: barStart },
      End: { track, step: barStart + beats - 1 },
      PageUp: { track, step: step - beats },
      PageDown: { track, step: step + beats },
    }[event.key]
    if (!to) return
    event.preventDefault()
    if (!song.tracks[to.track] || to.step < 0) return
    if (to.track === track && to.step >= loop) return
    moved.current = true
    onMove(to)
  }

  /** Turns the page, on the longest track if the chosen one doesn't reach that far. */
  const turnPage = (by: number) => {
    const step = first + by * pageSteps
    const track =
      step < loop ? at.track : song.tracks.findIndex((_, i) => loopSteps(song, i) === longest)
    onMove({ track, step })
  }

  const columns = { gridTemplateColumns: `repeat(${pageSteps}, minmax(1.5rem, 1fr))` }
  const barEdge = (step: number) =>
    step % beats === 0 && step !== first && 'border-l border-seq-bar-line'

  return (
    <div className="flex flex-col gap-2 rounded-sm border border-border-strong bg-seq-screen p-3 font-mono">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
        <p className="text-seq-ink">
          {t('sequencer.position', { step: at.step + 1 })}
          <span className="text-seq-ink-muted"> /{loop}</span>
        </p>
        <div className="flex items-center gap-1">
          <Button
            size="icon"
            aria-label={t('sequencer.earlier')}
            title={t('sequencer.earlier')}
            icon={<ChevronLeft size={16} aria-hidden />}
            disabled={first === 0}
            onClick={() => turnPage(-1)}
          />
          <p role="status" className="min-w-36 text-center text-seq-ink-muted">
            {t('sequencer.showing', {
              first: first / beats + 1,
              last: pageEnd / beats,
              total: longest / beats,
            })}
          </p>
          <Button
            size="icon"
            aria-label={t('sequencer.later')}
            title={t('sequencer.later')}
            icon={<ChevronRight size={16} aria-hidden />}
            disabled={first + pageSteps >= longest}
            onClick={() => turnPage(1)}
          />
        </div>
        <p className="ml-auto text-seq-ink">
          {t('sequencer.master', {
            bpm: song.bpm,
            beats,
            unit,
            timing: t(song.freeTiming ? 'sequencer.short.free' : 'sequencer.short.quantised'),
          })}
        </p>
      </div>
      <div className="overflow-x-auto pb-1">
        <div
          ref={gridRef}
          role="grid"
          tabIndex={-1}
          aria-label={t('sequencer.tracks')}
          aria-colcount={longest + 1}
          onKeyDown={onKeyDown}
          className="flex min-w-max flex-col gap-1.5 outline-none"
        >
          {song.tracks.map((track, index) => {
            const chosen = index === at.track
            const steps = notesByStep(song, index)
            const sounds = track.kit.filter((sound) => sound.kind !== 'none').length
            return (
              <div
                key={index}
                role="row"
                className={cn('flex items-center gap-3', trackColour(song, index))}
              >
                <div
                  role="rowheader"
                  aria-colindex={1}
                  className="sticky left-0 z-20 flex w-11 shrink-0 items-center gap-3 self-stretch bg-seq-screen pl-0.5 md:w-64"
                >
                  <span className="sr-only">
                    {t('sequencer.trackNumber', { track: index + 1 })}
                  </span>
                  <span
                    aria-hidden
                    className={cn(
                      'flex h-8 w-10 shrink-0 items-center justify-center rounded-sm border-2 bg-(--track)/20 text-sm text-seq-ink',
                      chosen ? 'border-seq-ink' : 'border-(--track)/60',
                    )}
                  >
                    {trackLetter(track)}
                    {index + 1}
                  </span>
                  <span className="hidden flex-1 items-baseline gap-3 whitespace-nowrap text-(--track) md:flex">
                    <span className="text-base">
                      {track.type === 'notes'
                        ? `#${String(track.patch).padStart(3, '0')}`
                        : t('sequencer.keysUsed', { count: sounds })}
                    </span>
                    {track.type === 'notes' && (
                      <span className="text-xs">
                        {t('sequencer.short.octave', {
                          octave: `${track.octave < 0 ? '−' : '+'}${Math.abs(track.octave)}`,
                        })}
                      </span>
                    )}
                    <span className="ml-auto text-xs">
                      {track.muted
                        ? t('sequencer.short.muted')
                        : t('sequencer.barCount', { count: track.bars })}
                    </span>
                  </span>
                </div>
                <div role="presentation" className="grid flex-1" style={columns}>
                  {page.map((step) => {
                    const notes = steps[step]
                    // Past the end of a shorter track: the row just stops, as on the device.
                    if (!notes) return null
                    const here = chosen && step === at.step
                    const filled = notes.starts.length > 0
                    const names = notes.starts
                      .toSorted((a, b) => a.key - b.key)
                      .map((event) => {
                        const count = heldSteps(song, event)
                        const key = kitKeyName(event.key)
                        return count > 1 ? t('sequencer.heldKey', { key, count }) : key
                      })
                    return (
                      <div
                        key={step}
                        role="gridcell"
                        aria-colindex={step + 2}
                        aria-selected={here}
                        className={cn('flex p-px', barEdge(step))}
                      >
                        <button
                          type="button"
                          tabIndex={here ? 0 : -1}
                          aria-label={t('sequencer.cell', {
                            track: index + 1,
                            bar: Math.floor(step / beats) + 1,
                            step: (step % beats) + 1,
                            notes: names.join(', ') || t('sequencer.empty'),
                          })}
                          onClick={() => onMove({ track: index, step })}
                          className={cn(
                            'relative h-11 flex-1 rounded-sm border py-1 focus-visible:z-10 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-glow',
                            filled
                              ? 'border-(--track) bg-(--track)'
                              : here
                                ? 'border-seq-cell-edge bg-seq-head'
                                : 'border-seq-cell-edge bg-black hover:bg-seq-head',
                            here && 'border-seq-ink ring-2 ring-seq-ink',
                          )}
                        >
                          <span aria-hidden className="relative block h-full">
                            {notes.held.map((key) => (
                              <Mark
                                key={`held-${key}`}
                                keyIndex={key}
                                className={cn('left-0', filled ? 'bg-seq-screen' : 'bg-(--track)')}
                              />
                            ))}
                            {notes.starts.map(({ key }) => (
                              <Mark
                                key={key}
                                keyIndex={key}
                                className="left-1 mr-1 rounded-xs bg-seq-screen"
                              />
                            ))}
                          </span>
                        </button>
                      </div>
                    )
                  })}
                </div>
              </div>
            )
          })}
        </div>
      </div>
    </div>
  )
}
