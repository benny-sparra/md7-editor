/**
 * Slice a Library loop into a kit (docs/plan/loop-slicing.md §8): a modal dialog with the loop's
 * waveform and slice points, a choice of hits or equal parts, the pieces as a radio group, a slider for the
 * chosen piece's start, and Make kit, which adds the pieces to the Library and puts them on the
 * kit from C4.
 */
import { Combine, Magnet, Play, Scissors, Square } from 'lucide-react'
import {
  useId,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type MouseEvent,
  type PointerEvent,
} from 'react'
import { useTranslation } from 'react-i18next'

import { formatNumber, framesToMs } from '@/components/format'
import { errorMessage, kitKeyName, tKey } from '@/components/messages'
import type { AuditionController } from '@/components/samples/types'
import { Button, Notice } from '@/components/ui/controls'
import { Dialog } from '@/components/ui/dialog'
import { InfoTip } from '@/components/ui/info-tip'
import { Segmented } from '@/components/ui/segmented'
import { useLoopSlicer, type SliceMode } from '@/hooks/use-loop-slicer'
import type { PlaceResult } from '@/hooks/use-place-on-kit'
import type { SetController } from '@/hooks/use-set'
import type { SlotsActions } from '@/hooks/use-slots'
import type { PlaceIssueCode } from '@/lib/card/model'
import { SLOT_COUNT } from '@/lib/card/types'
import { cn } from '@/lib/utils'
import { channelPeaks, peaksPath } from '@/lib/wav/peaks'
import { MAX_PIECES, pointLimits, type SliceIssueCode } from '@/lib/wav/slice'
import type { LibrarySample } from '@/lib/workspace/types'

const BUCKETS = 720
const MODES: readonly SliceMode[] = ['hits', 'equal']
const SNAP_KEY = 'md7.slice.snap'

function readSnap(): boolean {
  try {
    return localStorage.getItem(SNAP_KEY) !== 'off'
  } catch {
    return true
  }
}

function writeSnap(value: boolean) {
  try {
    localStorage.setItem(SNAP_KEY, value ? 'on' : 'off')
  } catch {
    // Storage may be blocked; the toggle still works for this session.
  }
}

/** The slider for one way of making points, holding its place while the other is in use. */
function ModeSlider({
  shown,
  label,
  hint,
  min,
  max,
  value,
  onChange,
}: {
  shown: boolean
  label: string
  hint: string
  min: number
  max: number
  value: number
  onChange: (value: number) => void
}) {
  const id = useId()
  return (
    <div
      className={cn(
        'col-start-1 row-start-1 flex items-center justify-between gap-2',
        !shown && 'invisible',
      )}
    >
      <label htmlFor={id} className="text-sm text-muted-foreground">
        {label}
      </label>
      <div className="flex items-center gap-2">
        <input
          id={id}
          type="range"
          min={min}
          max={max}
          step={1}
          value={value}
          aria-describedby={`${id}-hint`}
          onChange={(event) => onChange(Number(event.target.value))}
          className="w-32 accent-accent"
        />
        <span aria-hidden className="w-6 font-mono text-xs text-foreground">
          {value}
        </span>
      </div>
      <span id={`${id}-hint`} hidden>
        {hint}
      </span>
    </div>
  )
}

interface LoopSlicerProps {
  sample: LibrarySample
  set: SetController
  slotActions: SlotsActions
  audition: AuditionController
  /** Called when the dialog closes without making the kit. */
  onClose: () => void
  /** Called after the kit is made; the dialog closes. */
  onMade: (result: PlaceResult) => void
}

export function LoopSlicer({
  sample,
  set,
  slotActions,
  audition,
  onClose,
  onMade,
}: LoopSlicerProps) {
  const { t, i18n } = useTranslation()
  const id = useId()
  const track = useRef<HTMLDivElement>(null)
  const { state, actions } = useLoopSlicer(sample, set, slotActions, { snap: readSnap() })
  const [chosen, setChosen] = useState(0)
  const [drag, setDrag] = useState<{ index: number; frame: number } | null>(null)
  const [issue, setIssue] = useState<SliceIssueCode | PlaceIssueCode | null>(null)
  const { frames, points, pieces, sampleRate: rate } = state
  const index = Math.min(chosen, pieces.length - 1)
  const piece = pieces[index]

  const peaks = useMemo(() => channelPeaks(state.channels, BUCKETS), [state.channels])
  const ms = (frame: number) => formatNumber(framesToMs(frame, rate), i18n.language)
  const at = (frame: number) => `${(frame / Math.max(frames, 1)) * 100}%`
  const keyRange = (count: number) => ({
    count,
    first: kitKeyName(0),
    last: kitKeyName(Math.max(count - 1, 0)),
  })

  const frameAt = (clientX: number) => {
    const box = track.current?.getBoundingClientRect()
    if (!box || box.width === 0) return 0
    return Math.min(Math.max(0, Math.round(((clientX - box.left) / box.width) * frames)), frames)
  }
  const pieceAt = (frame: number) => {
    const found = pieces.findLastIndex((range) => frame >= range.start)
    return found < 0 ? null : found
  }

  const report = (result: SliceIssueCode | null | number) => {
    setIssue(typeof result === 'string' ? result : null)
    return result
  }

  const playKey = (number: number) => `slice:${sample.id}:${number}`
  const playingPiece = audition.state.playing === playKey(index)
  const playingLoop = audition.state.playing === `sample:${sample.id}`

  const playPiece = () => {
    if (playingPiece) return audition.actions.stop()
    const bytes = actions.pieceWav(index)
    if (bytes) void audition.actions.playBytes(playKey(index), bytes)
  }

  // Why each control can't act now, as the id of its description.
  const splitWhy =
    points.length >= MAX_PIECES
      ? 'too-many'
      : piece && piece.end - piece.start < state.minGap * 2
        ? 'too-short'
        : null
  const joinWhy = index === 0 ? 'first' : null
  const placement = state.placement
  const makeWhy = state.making
    ? 'making'
    : placement === 'kit.not-enough-slots'
      ? 'slots'
      : placement === 'kit.not-enough-keys'
        ? 'keys'
        : null

  const split = () => {
    if (splitWhy) return
    const result = report(actions.split(index))
    if (typeof result === 'number') setChosen(result)
  }
  const join = () => {
    if (joinWhy) return
    if (report(actions.remove(index)) === null) setChosen(index - 1)
  }
  const make = async () => {
    if (makeWhy) return
    setIssue(null)
    const result = await actions.make()
    if (typeof result === 'string') setIssue(result)
    else if (result) onMade(result)
  }

  const onPointKey = (event: KeyboardEvent<HTMLDivElement>) => {
    if (!piece) return
    const fine = Math.max(1, Math.round(rate / 1000))
    const coarse = fine * 10
    const limits = pointLimits(points, index, frames, state.minGap)
    const current = points[index]
    const steps: Record<string, number> = {
      ArrowLeft: -fine,
      ArrowDown: -fine,
      ArrowRight: fine,
      ArrowUp: fine,
      PageDown: -coarse,
      PageUp: coarse,
      Home: limits.start - current,
      End: limits.end - current,
    }
    const step = steps[event.key]
    if (step === undefined) return
    event.preventDefault()
    const scaled =
      event.key === 'Home' || event.key === 'End' ? step : step * (event.shiftKey ? 10 : 1)
    actions.move(index, current + scaled, current)
  }

  const onPiecesKey = (event: KeyboardEvent<HTMLDivElement>) => {
    const target = event.key === 'Home' ? 0 : event.key === 'End' ? pieces.length - 1 : null
    if (target === null) return
    event.preventDefault()
    setChosen(target)
    event.currentTarget.querySelectorAll<HTMLInputElement>('input[type="radio"]')[target]?.focus()
  }

  const markerHandlers = (marker: number) => ({
    onPointerDown: (event: PointerEvent<HTMLDivElement>) => {
      event.stopPropagation()
      event.currentTarget.setPointerCapture?.(event.pointerId)
      setChosen(marker)
      setDrag({ index: marker, frame: points[marker] })
    },
    onPointerMove: (event: PointerEvent<HTMLDivElement>) => {
      if (drag?.index !== marker) return
      setDrag({ index: marker, frame: frameAt(event.clientX) })
    },
    onPointerUp: (event: PointerEvent<HTMLDivElement>) => {
      event.stopPropagation()
      if (drag?.index !== marker) return
      setDrag(null)
      if (drag.frame !== points[marker]) actions.move(marker, drag.frame)
    },
    onPointerCancel: () => setDrag(null),
    onDoubleClick: (event: MouseEvent<HTMLDivElement>) => {
      event.stopPropagation()
      if (marker > 0 && report(actions.remove(marker)) === null) setChosen(marker - 1)
    },
  })

  const status = (() => {
    if (state.status === 'loading') return t('slice.loading')
    if (state.status !== 'ready') return ''
    if (state.mode === 'equal') {
      const cut = state.edited ? 'slice.pieces' : 'slice.equalPieces'
      const text = t(cut, keyRange(pieces.length))
      const atLimit = !state.edited && state.maxCount < MAX_PIECES && state.count === state.maxCount
      return atLimit ? `${text} ${t('slice.tooShortForMore')}` : text
    }
    const parts = [t('slice.found', { count: state.found })]
    if (state.found > MAX_PIECES && !state.edited) {
      parts.push(t('slice.kept', { kept: MAX_PIECES, count: state.found }))
    }
    parts.push(t('slice.pieces', keyRange(pieces.length)))
    return parts.join(' ')
  })()

  return (
    <Dialog
      title={t('slice.title', { name: sample.name })}
      onClose={onClose}
      className="w-[min(56rem,calc(100vw-1rem))]"
      footer={
        <div className="flex items-center justify-end gap-3 border-t border-border px-4 py-3">
          <p id={`${id}-make-hint`} className="text-xs text-muted-foreground">
            {makeWhy === 'slots'
              ? t('slice.notEnoughSlots', {
                  count: pieces.length,
                  free: SLOT_COUNT - set.state.info.slots.length,
                })
              : t('slice.makeHint', keyRange(pieces.length))}
          </p>
          <Button
            variant="primary"
            aria-disabled={makeWhy || state.status !== 'ready' ? true : undefined}
            aria-describedby={
              makeWhy && makeWhy !== 'slots' ? `${id}-${makeWhy}` : `${id}-make-hint`
            }
            className={cn((makeWhy || state.status !== 'ready') && 'opacity-60')}
            onClick={() => void make()}
          >
            {state.making ? t('slice.making') : t('slice.make')}
          </Button>
        </div>
      }
    >
      <div className="flex flex-col gap-3 p-4">
        {state.status === 'failed' && (
          <Notice tone="error" role="alert">
            {state.error ? errorMessage(t, state.error) : t('slice.failed')}
          </Notice>
        )}
        {state.status === 'ready' && (
          <>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
              <Segmented
                label={t('slice.mode')}
                value={state.mode}
                options={MODES.map((value) => ({ value, label: t(`slice.modes.${value}`) }))}
                onChange={(mode) => {
                  setIssue(null)
                  actions.setMode(mode)
                }}
              />
              {/* Both sliders share one cell, so nothing beside them moves when the mode changes. */}
              <div className="grid">
                <ModeSlider
                  shown={state.mode === 'hits'}
                  label={t('slice.sensitivity')}
                  hint={t('slice.sensitivityHint')}
                  min={0}
                  max={100}
                  value={state.sensitivity}
                  onChange={(value) => {
                    setIssue(null)
                    actions.setSensitivity(value)
                  }}
                />
                <ModeSlider
                  shown={state.mode === 'equal'}
                  label={t('slice.count')}
                  hint={t('slice.countHint', { max: state.maxCount })}
                  min={1}
                  max={state.maxCount}
                  value={state.count}
                  onChange={(value) => {
                    setIssue(null)
                    actions.setCount(value)
                  }}
                />
              </div>
              <Button
                variant="quiet"
                aria-pressed={state.snap}
                icon={<Magnet size={16} aria-hidden />}
                className={cn(state.snap && 'text-glow')}
                onClick={() => {
                  writeSnap(!state.snap)
                  actions.setSnap(!state.snap)
                }}
              >
                {t('slice.snap')}
              </Button>
              <div className="ml-auto">
                <InfoTip label={t('slice.helpLabel')}>{t('slice.help')}</InfoTip>
              </div>
            </div>

            <p
              id={`${id}-pieces`}
              className="-mb-1 text-xs font-medium tracking-widest text-muted-foreground uppercase"
            >
              {t('slice.piecesLegend')}
            </p>
            <div
              role="radiogroup"
              tabIndex={-1}
              aria-labelledby={`${id}-pieces`}
              onKeyDown={onPiecesKey}
              className="grid grid-cols-[repeat(auto-fill,minmax(9.25rem,1fr))] gap-1"
            >
              {pieces.map((range, number) => (
                <label
                  key={number}
                  className={cn(
                    'cursor-pointer rounded-sm border px-2 py-1 font-mono text-xs has-focus-visible:outline-2 has-focus-visible:outline-glow',
                    number === index
                      ? 'border-accent bg-raised text-heading'
                      : 'border-border hover:bg-raised',
                  )}
                >
                  <input
                    type="radio"
                    name={`${id}-piece`}
                    className="sr-only"
                    checked={number === index}
                    onChange={() => setChosen(number)}
                  />
                  {t('slice.piece', {
                    number: number + 1,
                    key: kitKeyName(number),
                    length: ms(range.end - range.start),
                  })}
                </label>
              ))}
              {/* Room for a piece per key, so the waveform stays put as the number changes. */}
              {Array.from({ length: MAX_PIECES - pieces.length }, (_, number) => (
                <span
                  key={`room-${number}`}
                  aria-hidden
                  className="invisible border px-2 py-1 font-mono text-xs"
                >
                  0
                </span>
              ))}
            </div>

            <div className="border border-border bg-background">
              <div
                ref={track}
                className="relative h-40 cursor-crosshair touch-none select-none"
                onPointerDown={(event) => {
                  if (event.target !== event.currentTarget && !(event.target instanceof SVGElement))
                    return
                  const found = pieceAt(frameAt(event.clientX))
                  if (found !== null) setChosen(found)
                }}
                onDoubleClick={(event) => {
                  if (event.target !== event.currentTarget && !(event.target instanceof SVGElement))
                    return
                  const result = report(actions.add(frameAt(event.clientX)))
                  if (result === null) {
                    const added = pieceAt(frameAt(event.clientX))
                    if (added !== null) setChosen(added)
                  }
                }}
              >
                <svg
                  aria-hidden
                  viewBox={`0 0 ${BUCKETS} 100`}
                  preserveAspectRatio="none"
                  className="absolute inset-0 size-full text-surface-foreground"
                >
                  <path d={peaksPath(peaks)} stroke="currentColor" strokeWidth={1} fill="none" />
                </svg>
                {points[0] > 0 && (
                  <div
                    aria-hidden
                    className="pointer-events-none absolute inset-y-0 left-0 bg-surface/70"
                    style={{ width: at(points[0]) }}
                  />
                )}
                {piece && (
                  <div
                    aria-hidden
                    className="pointer-events-none absolute inset-y-0 bg-accent/20"
                    style={{ left: at(piece.start), width: at(piece.end - piece.start) }}
                  />
                )}
                {points.map((point, marker) => {
                  const frame = drag?.index === marker ? drag.frame : point
                  const isChosen = marker === index
                  const handlers = markerHandlers(marker)
                  return (
                    <div
                      key={marker}
                      {...(isChosen
                        ? {
                            role: 'slider',
                            tabIndex: 0,
                            'aria-label': t('slice.pointStart', { number: marker + 1 }),
                            'aria-valuemin': pointLimits(points, marker, frames, state.minGap)
                              .start,
                            'aria-valuemax': pointLimits(points, marker, frames, state.minGap).end,
                            'aria-valuenow': point,
                            'aria-valuetext': t('trim.valueText', {
                              ms: ms(point),
                              frames: formatNumber(point, i18n.language),
                            }),
                            onKeyDown: onPointKey,
                          }
                        : { 'aria-hidden': true })}
                      {...handlers}
                      data-point={marker}
                      style={{ left: at(frame) }}
                      className="absolute top-0 bottom-0 -ml-2 flex w-4 cursor-ew-resize touch-none justify-center"
                    >
                      <span
                        aria-hidden
                        className={cn(
                          'h-full w-0.5',
                          isChosen ? 'bg-accent' : 'bg-muted-foreground',
                        )}
                      />
                      <span
                        aria-hidden
                        className={cn(
                          'absolute top-0 left-2 px-0.5 font-mono text-xs',
                          isChosen ? 'text-heading' : 'text-muted-foreground',
                        )}
                      >
                        {marker + 1}
                      </span>
                    </div>
                  )
                })}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <Button
                icon={
                  playingPiece ? <Square size={14} aria-hidden /> : <Play size={14} aria-hidden />
                }
                onClick={playPiece}
              >
                {playingPiece ? t('slice.stop') : t('slice.playPiece', { number: index + 1 })}
              </Button>
              <Button
                icon={
                  playingLoop ? <Square size={14} aria-hidden /> : <Play size={14} aria-hidden />
                }
                onClick={() =>
                  playingLoop
                    ? audition.actions.stop()
                    : void audition.actions.playSample(sample.id)
                }
              >
                {playingLoop ? t('slice.stop') : t('slice.playLoop')}
              </Button>
              <Button
                icon={<Scissors size={14} aria-hidden />}
                aria-disabled={splitWhy ? true : undefined}
                aria-describedby={splitWhy ? `${id}-${splitWhy}` : undefined}
                className={cn(splitWhy && 'opacity-50')}
                onClick={split}
              >
                {t('slice.split')}
              </Button>
              <Button
                icon={<Combine size={14} aria-hidden />}
                aria-disabled={joinWhy ? true : undefined}
                aria-describedby={joinWhy ? `${id}-${joinWhy}` : undefined}
                className={cn(joinWhy && 'opacity-50')}
                onClick={join}
              >
                {t('slice.join')}
              </Button>
            </div>

            {issue && (
              <Notice tone="error" role="alert">
                {tKey(t, `slice.issue.${issue}`, { count: MAX_PIECES })}
              </Notice>
            )}
            {state.error && (
              <Notice tone="error" role="alert">
                {errorMessage(t, state.error)}
              </Notice>
            )}
          </>
        )}
        <p role="status" className="min-h-8 text-xs text-muted-foreground sm:min-h-4">
          {status}
        </p>
      </div>

      {(
        [
          ['too-many', t('slice.issue.slice.too-many', { count: MAX_PIECES })],
          ['too-short', t('slice.tooShort')],
          ['first', t('slice.firstPiece')],
          ['making', t('slice.making')],
          ['keys', t('slice.issue.kit.not-enough-keys')],
        ] as const
      ).map(([key, text]) => (
        <span key={key} id={`${id}-${key}`} hidden>
          {text}
        </span>
      ))}
    </Dialog>
  )
}
