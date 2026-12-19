/**
 * The chosen patch, over the patch list: a drawing of its sound on a platter's grooves beside its
 * name, tags, Play, favourite and the button that folds out its editor beneath them. The drawing
 * is decoration; the editor says what it shows.
 */
import { ChevronDown, Play, Square, Star } from 'lucide-react'
import { useId, type ReactNode, type Ref } from 'react'
import { useTranslation } from 'react-i18next'

import { usePeaks } from '@/hooks/use-peaks'
import type { SetController } from '@/hooks/use-set'
import type { Dx7Voice } from '@/lib/patches/dx7'
import { dx7EnvelopePath, dx7EnvelopePoints, dx7Panel } from '@/lib/patches/dx7-view'
import type { JunoPatch } from '@/lib/patches/juno'
import { junoEnvelopePath, junoEnvelopePoints } from '@/lib/patches/juno-view'
import { cn } from '@/lib/utils'
import { peaksPath } from '@/lib/wav/peaks'
import { Button } from '@/components/ui/controls'
import { InfoTip } from '@/components/ui/info-tip'
import type { FilledSlotRow } from './user-patch-row'

interface Point {
  x: number
  y: number
}

/**
 * A trace in the envelopes' 400 × 180 view box, with a square on each corner. A short one is moved
 * to the middle of the grooves.
 */
function Trace({ path, points = [] }: { path: string; points?: readonly Point[] }) {
  const left = points.length > 0 ? (8 + points[points.length - 1].x) / 2 - 200 : 0
  return (
    <svg
      viewBox={`${left} 0 400 180`}
      className="absolute inset-0 m-auto h-full w-[min(90%,26rem)] overflow-visible"
      fill="none"
    >
      <path d={path} className="stroke-heading" strokeWidth={2} strokeLinejoin="round" />
      {points.map(({ x, y }, index) => (
        <rect
          key={index}
          x={x - 5}
          y={y - 5}
          width={10}
          height={10}
          className="fill-surface stroke-accent"
          strokeWidth={2}
        />
      ))}
    </svg>
  )
}

export function JunoArt({ patch }: { patch: JunoPatch }) {
  return <Trace path={junoEnvelopePath(patch)} points={junoEnvelopePoints(patch)} />
}

/** The envelope of the loudest operator that is heard. */
export function Dx7Art({ voice }: { voice: Dx7Voice }) {
  const { envelope } = dx7Panel(voice)
    .operators.filter((operator) => operator.role === 'carrier')
    .reduce((loudest, operator) => (operator.output > loudest.output ? operator : loudest))
  return <Trace path={dx7EnvelopePath(envelope)} points={dx7EnvelopePoints(envelope)} />
}

/** Two turns of a sine, for a patch with no settings to draw. */
export function WaveArt() {
  return <Trace path="M 8 90 q 48 -120 96 0 t 96 0 t 96 0 t 96 0" />
}

const BUCKETS = 160

export function SampleArt({ set, row }: { set: SetController; row: FilledSlotRow }) {
  const { peaks, failed } = usePeaks(set, row.record, row.wav, BUCKETS)
  return (
    <svg
      viewBox={`0 0 ${BUCKETS} 100`}
      preserveAspectRatio="none"
      className="absolute inset-0 m-auto h-3/5 w-[min(90%,26rem)] stroke-heading"
      fill="none"
    >
      <path
        d={peaks && !failed ? peaksPath(peaks) : `M0 50H${BUCKETS}`}
        strokeWidth={1.5}
        vectorEffect="non-scaling-stroke"
      />
    </svg>
  )
}

export function NowPlaying({
  name,
  facts,
  art,
  tags,
  silent,
  playing,
  previewNoteId,
  onPlay,
  onStop,
  favourite,
  onFavourite,
  editLabel,
  editRef,
  open,
  onToggle,
  children,
}: {
  name: string
  /** What the line over the name says: its bank, its number and whether it's edited. */
  facts: readonly string[]
  art: ReactNode
  tags?: ReactNode
  /** Why it makes no sound, if it doesn't. */
  silent: string | null
  playing: boolean
  /** The text saying what Play in the browser is. */
  previewNoteId: string | undefined
  onPlay: () => void
  onStop: () => void
  favourite: boolean
  onFavourite: () => void
  editLabel: string
  editRef: Ref<HTMLButtonElement>
  /** Whether the editor is folded out. */
  open: boolean
  onToggle: () => void
  /** The editor, while open. */
  children?: ReactNode
}) {
  const { t } = useTranslation()
  const headingId = useId()
  const silentId = useId()
  const editorId = useId()
  return (
    <section
      aria-labelledby={headingId}
      className="overflow-hidden rounded-sm border border-border bg-surface"
    >
      <div className="grid md:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)]">
        <div aria-hidden className="relative h-40 overflow-hidden md:h-60">
          <span className="absolute top-1/2 left-1/2 size-[34rem] -translate-x-1/2 -translate-y-1/2 chrome-grooves motion-safe:animate-groove-pulse" />
          {art}
        </div>
        <div className="flex min-w-0 flex-col justify-center gap-3 p-6">
          <div className="min-w-0">
            <p className="flex h-6 items-center gap-1 text-sm text-muted-foreground">
              {facts.join(' · ')}
              {silent && (
                <InfoTip hover label={t('patches.silent.why', { name })}>
                  {silent}
                </InfoTip>
              )}
            </p>
            <h2
              id={headingId}
              title={name}
              className="truncate font-display text-2xl font-bold text-heading sm:text-3xl"
            >
              {name}
            </h2>
          </div>
          {/* Room for a line of tags, so one added or taken off moves nothing. */}
          <div className="min-h-6">{tags}</div>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="primary"
              className="min-w-24 justify-center"
              // Still a Stop if an edit silences a patch that's playing.
              disabled={silent !== null && !playing}
              aria-describedby={silent ? silentId : previewNoteId}
              icon={
                playing ? (
                  <Square size={12} aria-hidden fill="currentColor" />
                ) : (
                  <Play size={12} aria-hidden fill="currentColor" />
                )
              }
              onClick={playing ? onStop : onPlay}
            >
              {playing ? t('audition.stop') : t('patches.now.play')}
            </Button>
            {silent && (
              <span id={silentId} hidden>
                {silent}
              </span>
            )}
            <Button
              ref={editRef}
              aria-expanded={open}
              aria-controls={open ? editorId : undefined}
              icon={
                <ChevronDown
                  size={14}
                  aria-hidden
                  className={cn(
                    'transition-transform motion-reduce:transition-none',
                    open && 'rotate-180',
                  )}
                />
              }
              onClick={onToggle}
            >
              {editLabel}
            </Button>
            <Button
              variant="quiet"
              aria-pressed={favourite}
              icon={
                <Star
                  size={16}
                  aria-hidden
                  className={favourite ? 'fill-glow text-glow' : 'text-muted-foreground'}
                />
              }
              onClick={onFavourite}
            >
              {t('patches.now.favourite')}
            </Button>
          </div>
        </div>
      </div>
      {open && (
        <div id={editorId} className="border-t border-border p-4">
          {children}
        </div>
      )}
    </section>
  )
}
