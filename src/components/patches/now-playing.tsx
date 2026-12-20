/**
 * The chosen patch, over the patch list: its wave on a platter's grooves beside its
 * name, tags, favourite and the row that slides out its editor
 * beneath, with buttons to step through the list. The wave follows an edit as it's made. It's
 * decoration; the editor says what makes it.
 */
import { ChevronDown, ChevronLeft, ChevronRight, Star } from 'lucide-react'
import { useId, useMemo, type ReactNode, type Ref } from 'react'
import { useTranslation } from 'react-i18next'

import { usePeaks } from '@/hooks/use-peaks'
import type { SetController } from '@/hooks/use-set'
import type { Dx7Voice } from '@/lib/patches/dx7'
import type { JunoPatch } from '@/lib/patches/juno'
import { SINE_WAVE, dx7Waveform, junoWaveform } from '@/lib/patches/waveform'
import { cn } from '@/lib/utils'
import { peaksPath } from '@/lib/wav/peaks'
import { Button } from '@/components/ui/controls'
import { Drawer } from '@/components/ui/drawer'
import { IconButton } from '@/components/ui/icon-button'
import { InfoTip } from '@/components/ui/info-tip'
import { PatchScope } from './patch-scope'
import type { FilledSlotRow } from './user-patch-row'

export function JunoArt({ patch }: { patch: JunoPatch }) {
  return <PatchScope wave={useMemo(() => junoWaveform(patch), [patch])} />
}

export function Dx7Art({ voice }: { voice: Dx7Voice }) {
  return <PatchScope wave={useMemo(() => dx7Waveform(voice), [voice])} />
}

/** A plain sine, for a patch with no settings to draw. */
export function WaveArt() {
  return <PatchScope wave={SINE_WAVE} />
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

/** The row under the patch, as tall whether it opens an editor or says there's none. */
const barClass =
  'flex min-h-8 items-center px-4 font-display text-sm font-bold tracking-[0.03em] uppercase md:col-span-2'

export function NowPlaying({
  name,
  facts,
  art,
  tags,
  silent,
  favourite,
  onFavourite,
  onStep,
  editLabel,
  editRef,
  editing,
  onEdit,
  children,
}: {
  name: string
  /** What the line over the name says: its bank, its number and whether it's edited. */
  facts: readonly string[]
  art: ReactNode
  tags?: ReactNode
  /** Why it makes no sound, if it doesn't. */
  silent: string | null
  favourite: boolean
  onFavourite: () => void
  /** Shows the patch before or after it in the list. */
  onStep: (by: -1 | 1) => void
  editLabel: string
  editRef: Ref<HTMLButtonElement>
  /** Whether the editor is out, under the rest. */
  editing: boolean
  /** Opens and shuts the editor, or null when the patch has nothing to edit. */
  onEdit: (() => void) | null
  /** The editor. */
  children: ReactNode
}) {
  const { t } = useTranslation()
  const headingId = useId()
  const editorId = useId()

  const step = (by: -1 | 1) => (
    <IconButton
      variant="secondary"
      size="icon"
      className="size-9"
      label={t(by < 0 ? 'patches.now.previous' : 'patches.now.next')}
      icon={by < 0 ? <ChevronLeft size={18} aria-hidden /> : <ChevronRight size={18} aria-hidden />}
      onClick={() => onStep(by)}
    />
  )
  const star = (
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
      <span className="max-sm:sr-only">{t('patches.now.favourite')}</span>
    </Button>
  )

  const heading = (
    <div className="min-w-0 flex-1">
      {/* Tall enough for the tags, so one added or taken off moves nothing. */}
      <div className="flex min-h-9 flex-wrap items-center gap-x-3 gap-y-1">
        <p className="flex items-center gap-1 text-sm text-muted-foreground">
          {facts.join(' · ')}
          {silent && (
            <InfoTip hover label={t('patches.silent.why', { name })}>
              {silent}
            </InfoTip>
          )}
        </p>
        {tags}
        <div className="ml-auto">{star}</div>
      </div>
      {/* The arrows come first, so the name's length doesn't move them between presses. */}
      <div className="mt-2 flex items-center gap-3">
        <div className="flex shrink-0 gap-1">
          {step(-1)}
          {step(1)}
        </div>
        <h2
          id={headingId}
          title={name}
          className="min-w-0 flex-1 truncate font-display text-2xl font-bold text-heading sm:text-3xl"
        >
          {name}
        </h2>
      </div>
    </div>
  )
  return (
    <section
      aria-labelledby={headingId}
      className="overflow-clip rounded-sm border border-border bg-surface"
    >
      {/* Stays in view over a long editor, where the window has the height for both. */}
      <div className="relative z-10 grid bg-surface md:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)] md:[@media(min-height:50rem)]:sticky md:[@media(min-height:50rem)]:top-0">
        <div aria-hidden className="relative h-28 overflow-hidden md:h-36">
          <span className="absolute top-1/2 left-1/2 size-[34rem] -translate-x-1/2 -translate-y-1/2 chrome-grooves motion-safe:animate-groove-pulse" />
          {art}
        </div>
        <div className="flex min-w-0 flex-col justify-center px-6 py-4">{heading}</div>
        {/* The whole row opens and shuts the editor beneath it. */}
        {onEdit ? (
          <button
            ref={editRef}
            type="button"
            aria-expanded={editing}
            aria-controls={editorId}
            onClick={onEdit}
            className={cn(
              barClass,
              'cursor-pointer gap-2 bg-accent/25 text-left text-heading -outline-offset-2 transition-colors hover:bg-accent/40 motion-reduce:transition-none',
            )}
          >
            <ChevronDown
              size={16}
              aria-hidden
              className={cn(
                'transition-transform duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none',
                !editing && '-rotate-90',
              )}
            />
            {editLabel}
          </button>
        ) : (
          <p className={cn(barClass, 'bg-raised text-muted-foreground')}>
            {t('patches.now.noSettings')}
          </p>
        )}
      </div>
      <Drawer id={editorId} open={editing}>
        <div className="border-t border-border p-4">{children}</div>
      </Drawer>
    </section>
  )
}
