/**
 * The chosen patch, pad or sample, over the list on the Synth, Pads and Samples screens: its wave
 * on a platter's grooves beside its name, tags, favourite and Edit, with buttons to step through the
 * list. The wave is decoration; the editor says what makes it. The pads, the keys that play a patch,
 * or a sample's actions sit under them. Edit opens the editor in a dialog.
 */
import { ChevronLeft, ChevronRight, Pencil, Star } from 'lucide-react'
import { useEffect, useId, useMemo, useRef, useState, type ReactNode, type Ref } from 'react'
import { useTranslation } from 'react-i18next'

import { usePeaks } from '@/hooks/use-peaks'
import { useDevice } from '@/lib/device/device-provider'
import type { SetController } from '@/hooks/use-set'
import type { Dx7Voice } from '@/lib/patches/dx7'
import type { JunoPatch } from '@/lib/patches/juno'
import { SINE_WAVE, dx7Waveform, junoWaveform } from '@/lib/patches/waveform'
import { computePeaks, peaksPath, type Peaks } from '@/lib/wav/peaks'
import type { LibrarySample } from '@/lib/workspace/types'
import { Playhead } from '@/components/samples/playhead'
import type { AuditionController } from '@/components/samples/types'
import { Button } from '@/components/ui/controls'
import { Dialog } from '@/components/ui/dialog'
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

export function SampleArt({
  set,
  row,
  audition,
}: {
  set: SetController
  row: FilledSlotRow
  /** What plays the sample, to run a line along its wave as it does. */
  audition?: AuditionController
}) {
  const { peaks, failed } = usePeaks(set, row.record, row.wav, BUCKETS)
  return (
    <SampleLine d={peaks && !failed ? peaksPath(peaks) : undefined}>
      {audition && (
        <Playhead
          active={audition.state.playing === `slot:${row.slot}`}
          position={audition.actions.position}
          frames={row.record.frames}
        />
      )}
    </SampleLine>
  )
}

/** A Library sample's wave, read from its MD-7 copy, with a line along it as it plays. */
export function LibrarySampleArt({
  sample,
  audition,
}: {
  sample: LibrarySample
  audition: AuditionController
}) {
  const { library } = useDevice()
  const { info } = sample.md7
  // Kept with the sample it's for, so a new one starts from a flat line.
  const [read, setRead] = useState<{ id: string; peaks: Peaks } | null>(null)

  useEffect(() => {
    let live = true
    library
      .readMd7(sample.id)
      .then((bytes) => {
        if (live) setRead({ id: sample.id, peaks: computePeaks(bytes, info, BUCKETS) })
      })
      // A flat line says there's nothing to draw.
      .catch(() => undefined)
    return () => {
      live = false
    }
  }, [library, sample.id, info])

  return (
    <SampleLine d={read?.id === sample.id ? peaksPath(read.peaks) : undefined}>
      <Playhead
        active={audition.state.playing === `sample:${sample.id}`}
        position={audition.actions.position}
        frames={info.frames}
      />
    </SampleLine>
  )
}

/** The size of the dialog a sample is edited in, on Pads and Samples. */
export const SAMPLE_EDITOR_SIZE = 'h-[min(34rem,calc(100dvh-2rem))] w-[min(56rem,calc(100vw-1rem))]'

/** A sample's wave, or a flat line where there's none to draw, with anything laid over it. */
export function SampleLine({
  d = `M0 50H${BUCKETS}`,
  children,
}: {
  d?: string | undefined
  children?: ReactNode
}) {
  return (
    <div className="absolute inset-0 m-auto h-3/5 w-[min(90%,26rem)]">
      <svg
        viewBox={`0 0 ${BUCKETS} 100`}
        preserveAspectRatio="none"
        className="size-full stroke-heading"
        fill="none"
      >
        <path d={d} strokeWidth={1.5} vectorEffect="non-scaling-stroke" />
      </svg>
      {children}
    </div>
  )
}

export function NowPlaying({
  name,
  facts,
  art,
  tags,
  silent,
  favourite,
  onFavourite,
  onStep,
  stepLabels,
  controls,
  notices,
  editLabel,
  noEditLabel,
  editRef,
  editing,
  onEdit,
  onDismiss,
  onClose,
  editor,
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
  /** Stars it, or null when there's nothing to star. */
  onFavourite: (() => void) | null
  /** Shows the one before or after it. */
  onStep: (by: -1 | 1) => void
  stepLabels: { previous: string; next: string }
  /** The pads it was chosen from, or the keys that play it. */
  controls?: ReactNode
  /** The screen's toasts, which show in the editor while it's open: it covers the page's. */
  notices?: ReactNode
  editLabel: string
  /** Why there's nothing to edit, when there isn't. */
  noEditLabel: string
  editRef: Ref<HTMLButtonElement>
  /** Whether the editor is open. */
  editing: boolean
  /** Opens the editor, or null when there's nothing to edit. */
  onEdit: (() => void) | null
  /** Closes the editor, which may ask first. */
  onDismiss: () => void
  /** Closes it at once, when the browser has already shut the dialog. */
  onClose: () => void
  /** How the editor's dialog differs from screen to screen. */
  editor: {
    /** Sets its size. */
    className: string
    /** Its wave, where the editor doesn't draw one. */
    art?: ReactNode
    /** Buttons beside its facts. */
    actions?: ReactNode
    /** What it says on reaching something with nothing to edit; `noEditLabel` by default. */
    nothing?: string
  }
  /** The editor. */
  children: ReactNode
}) {
  const { t } = useTranslation()
  const headingId = useId()
  const whyId = useId()
  const editorBody = useRef<HTMLDivElement>(null)

  const step = (by: -1 | 1) => (
    <IconButton
      variant="secondary"
      size="icon"
      className="size-9"
      label={by < 0 ? stepLabels.previous : stepLabels.next}
      icon={by < 0 ? <ChevronLeft size={18} aria-hidden /> : <ChevronRight size={18} aria-hidden />}
      onClick={() => onStep(by)}
    />
  )
  const star = onFavourite && (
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
  const why = silent && (
    <InfoTip hover label={t('patches.silent.why', { name })}>
      {silent}
    </InfoTip>
  )

  const heading = (
    <div className="min-w-0 flex-1">
      {/* Tall enough for the tags, so one added or taken off moves nothing. */}
      <div className="flex min-h-9 flex-wrap items-center gap-x-3 gap-y-1">
        <p className="flex items-center gap-1 text-sm text-muted-foreground">
          {facts.join(' · ')}
          {why}
        </p>
        {!onEdit && (
          <p id={whyId} className="text-sm text-muted-foreground">
            {noEditLabel}
          </p>
        )}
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
        <Button
          ref={editRef}
          variant="primary"
          className="shrink-0 aria-disabled:cursor-not-allowed aria-disabled:opacity-60"
          icon={<Pencil size={16} aria-hidden />}
          aria-haspopup="dialog"
          aria-label={onEdit ? editLabel : undefined}
          aria-disabled={onEdit ? undefined : true}
          aria-describedby={onEdit ? undefined : whyId}
          onClick={onEdit ?? undefined}
        >
          {t('patches.now.edit')}
        </Button>
      </div>
    </div>
  )
  return (
    <>
      {!editing && notices}
      <section
        aria-labelledby={headingId}
        className="overflow-clip rounded-sm border border-border bg-surface"
      >
        <div className="grid md:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)]">
          <div aria-hidden className="relative h-28 overflow-hidden md:h-36">
            <span className="absolute top-1/2 left-1/2 size-[34rem] -translate-x-1/2 -translate-y-1/2 chrome-grooves motion-safe:animate-groove-pulse" />
            {art}
          </div>
          <div className="flex min-w-0 flex-col justify-center px-6 py-4">{heading}</div>
          {controls && <div className="min-w-0 md:col-span-2">{controls}</div>}
        </div>
      </section>
      {editing && (
        <Dialog
          data-plays-keys
          tone="signal"
          title={name}
          onDismiss={onDismiss}
          onClose={onClose}
          // Clear of the buttons, so the computer keys and Space play straight away.
          initialFocus={editorBody}
          className={editor.className}
          toolbar={
            <div className="flex h-13 shrink-0 items-center gap-3 border-b border-border px-4">
              <p className="flex min-w-0 items-center gap-1 text-sm text-muted-foreground">
                <span className="truncate">{facts.join(' · ')}</span>
                {why}
              </p>
              {editor.actions}
              {editor.art && (
                <div aria-hidden className="relative ml-auto h-full w-56 shrink-0 max-sm:hidden">
                  {editor.art}
                </div>
              )}
            </div>
          }
        >
          {notices}
          <div ref={editorBody} tabIndex={-1} className="flex min-h-full flex-col p-4 outline-none">
            {onEdit ? (
              children
            ) : (
              <p className="text-sm text-muted-foreground">{editor.nothing ?? noEditLabel}</p>
            )}
          </div>
        </Dialog>
      )}
    </>
  )
}
