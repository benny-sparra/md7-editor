/**
 * The sequencer's four tracks in the colours and wording of the MD-7's own screen (md7_display
 * `main/ui/ui_sequencer_mode.c`). The chosen track is open, with its notes to edit; the others are
 * the device's thin rows of steps, and open when clicked.
 *
 * The tracks are one tab stop, in the open track's notes. Up and Down past the notes reach the
 * thin rows, and Enter opens one. The computer keyboard's letters play the keys on the chosen step.
 */
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react'
import { useTranslation } from 'react-i18next'

import { kitKeyName } from '@/components/messages'
import { Button } from '@/components/ui/controls'
import { useComputerKeys } from '@/hooks/use-computer-keys'
import { heldSteps } from '@/lib/sequencer/edit'
import { TIME_SIGNATURES, loopSteps, stepsPerBar, type Song } from '@/lib/sequencer/song'
import { cn } from '@/lib/utils'
import { NoteGrid, type NotePosition } from './note-grid'
import { TrackInfo, trackColour } from './track-info'

/** About how many steps show at once, in whole bars. */
const PAGE_STEPS = 16

export function TrackScreen({
  song,
  at,
  onMove,
  onOpen,
  onToggle,
}: {
  song: Song
  at: NotePosition
  onMove: (to: NotePosition) => void
  onOpen: (track: number) => void
  onToggle: (at: NotePosition) => void
}) {
  const { t } = useTranslation()
  const tracksRef = useRef<HTMLDivElement>(null)
  const moved = useRef(false)
  const [typed, setTyped] = useState('')

  const open = song.selectedTrack
  const beats = stepsPerBar(song)
  const loop = loopSteps(song, open)
  const pageSteps = Math.max(1, Math.floor(PAGE_STEPS / beats)) * beats
  const first = Math.floor(at.step / pageSteps) * pageSteps
  const page = Array.from({ length: pageSteps }, (_, i) => first + i)
  const columns = `repeat(${pageSteps}, minmax(1.5rem, 1fr))`

  // Typing changes a note that isn't focused, so it is announced.
  const { label } = useComputerKeys((key) => {
    const on = song.tracks[open].events.some((event) => event.step === at.step && event.key === key)
    onToggle({ step: at.step, key })
    setTyped(t(on ? 'sequencer.removed' : 'sequencer.added', { key: kitKeyName(key) }))
  })

  const focusTrack = (track: number) =>
    tracksRef.current
      ?.querySelector<HTMLElement>(
        track === open ? '[role="grid"] button[tabindex="0"]' : `[data-track="${track}"]`,
      )
      ?.focus()

  // The note to focus may only exist once its page or track has rendered.
  useLayoutEffect(() => {
    if (!moved.current) return
    moved.current = false
    focusTrack(open)
  })

  /** Up and Down between tracks; the notes keep the ones that stay inside them. */
  const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (event.altKey || event.ctrlKey || event.metaKey) return
    const by = { ArrowUp: -1, ArrowDown: 1 }[event.key]
    if (!by || !(event.target instanceof HTMLElement)) return
    event.preventDefault()
    const from = event.target.closest<HTMLElement>('[data-track]')?.dataset.track
    focusTrack((from === undefined ? open : Number(from)) + by)
  }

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
            onClick={() => onMove({ ...at, step: first - pageSteps })}
          />
          <p role="status" className="min-w-36 text-center text-seq-ink-muted">
            {t(loop > beats ? 'sequencer.showing' : 'sequencer.oneBar', {
              first: first / beats + 1,
              last: Math.min(first + pageSteps, loop) / beats,
              total: loop / beats,
            })}
          </p>
          <Button
            size="icon"
            aria-label={t('sequencer.later')}
            title={t('sequencer.later')}
            icon={<ChevronRight size={16} aria-hidden />}
            disabled={first + pageSteps >= loop}
            onClick={() => onMove({ ...at, step: first + pageSteps })}
          />
        </div>
        <p className="ml-auto text-seq-ink">
          {t('sequencer.master', {
            bpm: song.bpm,
            beats,
            unit: TIME_SIGNATURES[song.timeSignature].unit,
            timing: t(song.freeTiming ? 'sequencer.short.free' : 'sequencer.short.quantised'),
          })}
        </p>
      </div>
      <div className="overflow-x-auto pb-1">
        <div
          ref={tracksRef}
          role="toolbar"
          tabIndex={-1}
          aria-label={t('sequencer.tracks')}
          onKeyDown={onKeyDown}
          className="flex min-w-max flex-col gap-2 outline-none"
        >
          {song.tracks.map((track, index) =>
            index === open ? (
              <div key={index} className={cn('flex', trackColour(song, index))}>
                <div className="sticky left-0 z-20 w-12 shrink-0 bg-seq-screen md:w-28">
                  <div className="flex flex-col items-start gap-2">
                    <TrackInfo track={track} index={index} open />
                  </div>
                </div>
                <NoteGrid
                  song={song}
                  track={index}
                  at={at}
                  page={page}
                  columns={columns}
                  keyLabel={label}
                  onMove={(to) => {
                    moved.current = true
                    onMove(to)
                  }}
                  onToggle={onToggle}
                />
              </div>
            ) : (
              <button
                key={index}
                type="button"
                data-track={index}
                tabIndex={-1}
                onClick={() => {
                  moved.current = true
                  onOpen(index)
                }}
                className={cn(
                  'flex rounded-sm text-left -outline-offset-2 hover:bg-(--track)/10 focus-visible:outline-2 focus-visible:outline-glow',
                  trackColour(song, index),
                )}
              >
                <span className="sticky left-0 z-10 mr-1 flex w-28 shrink-0 items-center gap-3 bg-seq-screen md:w-68 md:pr-6">
                  <span className="sr-only">{t('sequencer.open', { track: index + 1 })}</span>
                  <TrackInfo track={track} index={index} />
                </span>
                <Steps song={song} track={index} page={page} columns={columns} />
              </button>
            ),
          )}
        </div>
      </div>
      <p role="status" className="sr-only">
        {typed}
      </p>
    </div>
  )
}

/** A closed track's steps: filled where notes start, half as bright where they are held. */
function Steps({
  song,
  track,
  page,
  columns,
}: {
  song: Song
  track: number
  page: readonly number[]
  columns: string
}) {
  const beats = stepsPerBar(song)
  const loop = loopSteps(song, track)
  const { events } = song.tracks[track]
  const starts = new Set(events.map(({ step }) => step))
  const heldAt = (step: number) =>
    events.some((event) => event.step < step && event.step + heldSteps(song, event) > step)

  return (
    <span aria-hidden className="grid flex-1" style={{ gridTemplateColumns: columns }}>
      {page.map(
        (step) =>
          step < loop && (
            <span
              key={step}
              className={cn(
                'flex h-8 border-l p-px',
                step % beats === 0 && step !== page[0]
                  ? 'border-seq-bar-line'
                  : 'border-transparent',
              )}
            >
              <span
                className={cn(
                  'flex-1 rounded-xs border',
                  starts.has(step)
                    ? 'border-(--track) bg-(--track)'
                    : cn('border-seq-cell-edge', heldAt(step) ? 'bg-(--track)/50' : 'bg-black'),
                )}
              />
            </span>
          ),
      )}
    </span>
  )
}
