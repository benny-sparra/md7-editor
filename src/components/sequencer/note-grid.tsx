/**
 * The open track's notes: a row for each of the MD-7's 13 keys, highest at the top, and a column
 * for each step. A click, Space or Enter adds or removes a note. The grid is one tab stop: Left and
 * Right move by a step, Up and Down by a key, Page Up and Page Down by a bar, Home and End to the
 * ends of the bar. Up and Down past its edge are left to the tracks around it.
 */
import type { KeyboardEvent } from 'react'
import { useTranslation } from 'react-i18next'

import { kitKeyName } from '@/components/messages'
import { heldSteps } from '@/lib/sequencer/edit'
import { SEQ_KEYS, loopSteps, stepsPerBar, type Song } from '@/lib/sequencer/song'
import { cn } from '@/lib/utils'

const KEYS_DOWN = Array.from({ length: SEQ_KEYS }, (_, i) => SEQ_KEYS - 1 - i)
const isBlackKey = (key: number) => [1, 3, 6, 8, 10].includes(key % 12)

export interface NotePosition {
  step: number
  key: number
}

/** The notes that start on each step, with how long they last, and the ones still held there. */
function readNotes(song: Song, track: number) {
  const starts = new Map<string, number>()
  const held = new Set<string>()
  const loop = loopSteps(song, track)
  for (const event of song.tracks[track].events) {
    const count = heldSteps(song, event)
    starts.set(`${event.step}:${event.key}`, count)
    const end = Math.min(event.step + count, loop)
    for (let step = event.step + 1; step < end; step++) held.add(`${step}:${event.key}`)
  }
  return { starts, held }
}

export function NoteGrid({
  song,
  track,
  at,
  page,
  columns,
  keyLabel,
  onMove,
  onToggle,
}: {
  song: Song
  track: number
  at: NotePosition
  /** The steps showing. */
  page: readonly number[]
  columns: string
  /** The computer key that plays a key. */
  keyLabel: (key: number) => string
  onMove: (to: NotePosition) => void
  onToggle: (at: NotePosition) => void
}) {
  const { t } = useTranslation()
  const beats = stepsPerBar(song)
  const loop = loopSteps(song, track)
  const { starts, held } = readNotes(song, track)

  const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (event.altKey || event.ctrlKey || event.metaKey) return
    const { step, key } = at
    const barStart = step - (step % beats)
    const to = {
      ArrowLeft: { key, step: step - 1 },
      ArrowRight: { key, step: step + 1 },
      ArrowUp: { key: key + 1, step },
      ArrowDown: { key: key - 1, step },
      Home: { key, step: barStart },
      End: { key, step: barStart + beats - 1 },
      PageUp: { key, step: step - beats },
      PageDown: { key, step: step + beats },
    }[event.key]
    if (!to || to.key < 0 || to.key >= SEQ_KEYS) return
    event.preventDefault()
    event.stopPropagation()
    if (to.step >= 0 && to.step < loop) onMove(to)
  }

  return (
    <div
      role="grid"
      tabIndex={-1}
      aria-label={t('sequencer.notes', { track: track + 1 })}
      aria-colcount={loop + 1}
      onKeyDown={onKeyDown}
      className="flex-1 outline-none"
    >
      {KEYS_DOWN.map((key) => (
        <div key={key} role="row" className="flex h-6">
          <div
            role="rowheader"
            aria-colindex={1}
            aria-label={kitKeyName(key)}
            className={cn(
              'sticky left-12 w-16 shrink-0 md:left-28 md:w-40',
              // The black keys lie over the white ones either side.
              isBlackKey(key) ? 'z-30' : 'z-20',
            )}
          >
            <PianoKey
              pianoKey={key}
              letter={keyLabel(key)}
              on={starts.has(`${at.step}:${key}`)}
              onPress={() => onToggle({ step: at.step, key })}
            />
          </div>
          <div
            role="presentation"
            className={cn('ml-1 grid flex-1', !isBlackKey(key) && 'bg-seq-lane/60')}
            style={{ gridTemplateColumns: columns }}
          >
            {page.map((step) => {
              // Past the end of the track: the row stops, as on the device.
              if (step >= loop) return null
              const count = starts.get(`${step}:${key}`)
              const on = count !== undefined
              const tail = held.has(`${step}:${key}`)
              const here = step === at.step && key === at.key
              const place = {
                bar: Math.floor(step / beats) + 1,
                step: (step % beats) + 1,
                key: kitKeyName(key),
              }
              return (
                <div
                  key={step}
                  role="gridcell"
                  aria-colindex={step + 2}
                  className={cn(
                    'flex border-l p-px',
                    step % beats === 0 && step !== page[0]
                      ? 'border-seq-bar-line'
                      : 'border-transparent',
                  )}
                >
                  <button
                    type="button"
                    tabIndex={here ? 0 : -1}
                    aria-pressed={on}
                    aria-label={
                      on && count > 1
                        ? t('sequencer.heldCell', { ...place, count })
                        : t('sequencer.cell', place)
                    }
                    onFocus={() => {
                      if (!here) onMove({ step, key })
                    }}
                    onClick={() => {
                      if (!here) onMove({ step, key })
                      onToggle({ step, key })
                    }}
                    className={cn(
                      'relative flex flex-1 items-center rounded-xs border focus-visible:z-10 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-glow',
                      on
                        ? 'border-(--track) bg-(--track)'
                        : cn(
                            'border-seq-cell-edge hover:bg-(--track)/30',
                            step === at.step
                              ? 'bg-seq-head'
                              : isBlackKey(key)
                                ? 'bg-black'
                                : 'bg-seq-lane',
                          ),
                    )}
                  >
                    {tail && !on && <span aria-hidden className="h-1.5 w-full bg-(--track)" />}
                  </button>
                </div>
              )
            })}
          </div>
        </div>
      ))}
    </div>
  )
}

/**
 * A key of the piano down the side, pointing right. A white key reaches halfway behind the black
 * ones beside it, as on a real keyboard. Pressing it plays on the chosen step, as its letter does.
 */
function PianoKey({
  pianoKey,
  letter,
  on,
  onPress,
}: {
  pianoKey: number
  letter: string
  on: boolean
  onPress: () => void
}) {
  const { t } = useTranslation()
  const black = isBlackKey(pianoKey)
  const name = kitKeyName(pianoKey)

  return (
    <>
      <button
        type="button"
        tabIndex={-1}
        aria-pressed={on}
        aria-label={t('sequencer.pianoKey', { key: name })}
        onClick={onPress}
        className={cn(
          'absolute left-0 border border-seq-screen focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-glow',
          black
            ? 'inset-y-0.5 w-3/5 rounded-r-sm border-r-4'
            : cn(
                'right-0 rounded-r-md',
                pianoKey + 1 < SEQ_KEYS && isBlackKey(pianoKey + 1) ? '-top-3' : 'top-0',
                pianoKey > 0 && isBlackKey(pianoKey - 1) ? '-bottom-3' : 'bottom-0',
              ),
          on
            ? 'bg-(--track)'
            : black
              ? 'border-r-seq-key-tip bg-black hover:bg-seq-key-tip'
              : 'bg-seq-ink hover:bg-seq-ink-muted',
        )}
      />
      <span
        aria-hidden
        className={cn(
          'pointer-events-none absolute inset-y-0 flex items-center gap-2 text-xs',
          black ? 'left-2 md:left-3' : 'right-1.5 md:right-2.5',
          black && !on ? 'text-seq-ink' : 'text-on-accent',
        )}
      >
        {name}
        <span className="hidden w-2 text-center md:inline">{letter}</span>
      </span>
    </>
  )
}
