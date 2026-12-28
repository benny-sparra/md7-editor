/**
 * Edit one slot. Trim and tune (docs/v1-spec.md §5.3): a waveform from `computePeaks` with
 * draggable, keyboard-operable start and end markers, zoom, audition, and transpose. Edit audio
 * (docs/plan/sample-editing.md §6) changes the file itself, in `SampleEditor`. Tags changes the
 * tags of the Library sample in the slot (docs/plan/tagging.md §4.1), in `SlotTags`. The dialog it
 * sits in has the slot's name and the way out.
 */
import { Play, Square, ZoomIn, ZoomOut } from 'lucide-react'
import {
  useEffect,
  useId,
  useImperativeHandle,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent,
  type Ref,
} from 'react'
import { useTranslation } from 'react-i18next'

import type { AuditionController } from '@/components/samples/types'
import type { SetController } from '@/hooks/use-set'
import type { SlotsActions, SlotsState } from '@/hooks/use-slots'
import { ownValue } from '@/lib/own-value'
import { KIT_FIRST_NOTE, LIMITS, type SlotRecord } from '@/lib/card/types'
import { usePeaks } from '@/hooks/use-peaks'
import { peaksPath } from '@/lib/wav/peaks'
import type { WavInfo } from '@/lib/wav/types'
import { cn } from '@/lib/utils'
import { formatNumber, framesToMs } from '@/components/format'
import { errorMessage } from '@/components/messages'
import { UndoButtons, useUndoKeys, type SetUndo } from '@/components/sets/set-undo'
import { ConfirmDialog } from '@/components/ui/confirm-dialog'
import { Button, Notice, inputClass, labelClass } from '@/components/ui/controls'
import { InfoTip } from '@/components/ui/info-tip'
import { Knob } from '@/components/ui/knob'
import { ViewTabs } from '@/components/ui/view-tabs'
import { LoopToggle, readLoop, writeLoop } from './loop-toggle'
import { Playhead } from './playhead'
import { SampleEditor } from './sample-editor'
import { SlotTags } from './slot-tags'

/** Waveform columns at 1× zoom; the view stretches them to the panel width. */
const BASE_BUCKETS = 720
const ZOOMS = [1, 2, 4, 8, 16, 32]

type Marker = 'start' | 'end'
type Tab = 'trim' | 'edit' | 'tags'

interface TrimEditorProps {
  set: SetController
  record: SlotRecord
  wav: WavInfo | null | undefined
  /** Every slot, to offer the others that use the same file when saving an edit. */
  rows: SlotsState['rows']
  actions: SlotsActions
  audition: AuditionController
  /** Undo and redo for this slot's trim and tuning. */
  undo: SetUndo
  onClose: () => void
  /**
   * Set to this editor's close, which asks first when an audio edit isn't saved: for the dialog's
   * ways out, and the buttons that step to another slot.
   */
  closeRef?: Ref<() => void>
  /** Called after the slot's Library sample is tagged here, so the Library can catch up. */
  onTagged?: (() => void) | undefined
}

export function TrimEditor({
  set,
  record,
  wav,
  rows,
  actions,
  audition,
  undo,
  onClose,
  closeRef,
  onTagged,
}: TrimEditorProps) {
  const { t, i18n } = useTranslation()
  const headingId = useId()
  const tabsId = useId()
  const name =
    rows.find((row) => row.slot === record.slot)?.displayName ??
    record.file.slice(record.file.lastIndexOf('/') + 1)
  const [tab, setTab] = useState<Tab>('trim')
  // Edit audio has its own undo.
  useUndoKeys(undo, tab === 'trim')
  const [loop, setLoop] = useState(readLoop)
  // The edit tab loads the audio when first opened, then stays mounted so its draft survives.
  const [editOpened, setEditOpened] = useState(false)
  const [editDirty, setEditDirty] = useState(false)
  const [confirming, setConfirming] = useState(false)
  const close = () => {
    if (editDirty) setConfirming(true)
    else onClose()
  }
  useImperativeHandle(closeRef, () => close)

  const frames = record.frames
  const rate = record.sample_rate_hz
  const [zoom, setZoom] = useState(1)
  const buckets = BASE_BUCKETS * zoom
  const { peaks, failed } = usePeaks(set, record, wav, buckets)
  // The marker being dragged and where it is, committed on release.
  const [drag, setDrag] = useState<{ marker: Marker; frame: number } | null>(null)
  const track = useRef<HTMLDivElement>(null)
  const root = useRef<HTMLElement>(null)

  const end = record.end === 0 ? frames : record.end
  const shownStart = drag?.marker === 'start' ? drag.frame : record.start
  const shownEnd = drag?.marker === 'end' ? drag.frame : end

  const clampFor = (marker: Marker, frame: number) =>
    marker === 'start'
      ? Math.min(Math.max(0, Math.round(frame)), end - 1)
      : Math.min(Math.max(record.start + 1, Math.round(frame)), frames)

  // The press on a tuning disc under way, so all of its drag is one step to undo.
  const press = useRef<number>(undefined)
  const from = (control: string) => ({
    control: `${record.slot} ${control}`,
    press: press.current,
  })

  const commit = (marker: Marker, frame: number, dragged?: number) => {
    const value = clampFor(marker, frame)
    const use = { ...from(marker), press: dragged }
    try {
      if (marker === 'start') actions.trim(record.slot, value, record.end, use)
      // Dragging to the last frame stores 0, the firmware's "end of file".
      else actions.trim(record.slot, record.start, value >= frames ? 0 : value, use)
    } catch (error) {
      // A slot with no frames can't be trimmed; validation already says why.
      if (!(error instanceof RangeError)) throw error
    }
  }

  const frameAt = (clientX: number) => {
    const box = track.current?.getBoundingClientRect()
    if (!box || box.width === 0) return 0
    return ((clientX - box.left) / box.width) * frames
  }

  const pointerHandlers = (marker: Marker) => ({
    onPointerDown: (event: PointerEvent<HTMLDivElement>) => {
      event.currentTarget.setPointerCapture?.(event.pointerId)
      event.currentTarget.focus()
      setDrag({ marker, frame: clampFor(marker, frameAt(event.clientX)) })
    },
    onPointerMove: (event: PointerEvent<HTMLDivElement>) => {
      if (drag?.marker !== marker) return
      setDrag({ marker, frame: clampFor(marker, frameAt(event.clientX)) })
    },
    onPointerUp: (event: PointerEvent<HTMLDivElement>) => {
      if (drag?.marker !== marker) return
      commit(marker, drag.frame, event.timeStamp)
      setDrag(null)
    },
    onPointerCancel: () => setDrag(null),
  })

  const onMarkerKey = (marker: Marker, event: KeyboardEvent<HTMLDivElement>) => {
    const fine = Math.max(1, Math.round(frames / 1000))
    const coarse = Math.max(1, Math.round(frames / 20))
    const current = marker === 'start' ? record.start : end
    const steps: Record<string, number> = {
      ArrowLeft: -fine,
      ArrowDown: -fine,
      ArrowRight: fine,
      ArrowUp: fine,
      PageDown: -coarse,
      PageUp: coarse,
      Home: -frames,
      End: frames,
    }
    const step = steps[event.key]
    if (step === undefined) return
    event.preventDefault()
    commit(marker, current + step * (event.shiftKey ? 10 : 1))
  }

  const valueText = (marker: Marker, frame: number) =>
    marker === 'end' && frame >= frames
      ? t('trim.endOfFile')
      : t('trim.valueText', {
          ms: formatNumber(framesToMs(frame, rate), i18n.language),
          frames: formatNumber(frame, i18n.language),
        })

  const marker = (which: Marker, frame: number) => (
    <div
      role="slider"
      tabIndex={0}
      aria-label={t(`trim.${which}`)}
      aria-valuemin={which === 'start' ? 0 : record.start + 1}
      aria-valuemax={which === 'start' ? end - 1 : frames}
      aria-valuenow={frame}
      aria-valuetext={valueText(which, frame)}
      onKeyDown={(event) => onMarkerKey(which, event)}
      {...pointerHandlers(which)}
      style={{ left: `${(frame / Math.max(frames, 1)) * 100}%` }}
      className="absolute top-0 bottom-0 -ml-2 flex w-4 cursor-ew-resize touch-none justify-center"
    >
      <span aria-hidden className="h-full w-0.5 bg-accent" />
      <span
        aria-hidden
        className={cn('absolute top-0 size-3 bg-accent', which === 'start' ? 'left-2' : 'right-2')}
      />
    </div>
  )

  const playing = audition.state.playing === `slot:${record.slot}`
  const trimmedFrames = Math.max(0, shownEnd - shownStart)
  const semitones = record.pitch.base_note - KIT_FIRST_NOTE
  const cents = record.pitch.fine_cents
  const playTrim = () => {
    if (playing) audition.actions.stop()
    else void audition.actions.playSlot(set.state.source, record, { loop })
  }

  const changeLoop = (next: boolean) => {
    setLoop(next)
    writeLoop(next)
    // Either tab's play follows the box at once.
    audition.actions.setLoop(next)
  }

  // A trim or tuning change reaches the slot while it plays, so a loop can be tuned by ear.
  useEffect(() => {
    if (!playing) return
    audition.actions.retune({ start: record.start, end: record.end, semitones, cents })
  }, [playing, record.start, record.end, semitones, cents, audition.actions])

  // Space plays or stops what the open tab plays, unless focus is on a control that uses Space.
  const onSpace = useRef<(event: globalThis.KeyboardEvent) => void>(() => {})
  onSpace.current = (event) => {
    if (event.key !== ' ' || event.repeat || event.ctrlKey || event.metaKey || event.altKey) return
    const target = event.target as Element
    if (
      target.closest(
        'button, a, input, select, textarea, summary, [contenteditable], [role="slider"], [role="menu"], [role="tab"]',
      ) ||
      // A question or an effect's settings, over the dialog this is in.
      [...document.querySelectorAll('dialog[open]')].some(
        (dialog) => !dialog.contains(root.current),
      )
    )
      return
    event.preventDefault()
    if (tab === 'trim') playTrim()
    else
      document
        .getElementById(`${tabsId}-edit-panel`)
        ?.querySelector<HTMLElement>('[data-tool="play"]')
        ?.click()
  }
  useEffect(() => {
    const listener = (event: globalThis.KeyboardEvent) => onSpace.current(event)
    document.addEventListener('keydown', listener)
    return () => document.removeEventListener('keydown', listener)
  }, [])

  // The trim fields show milliseconds to a tenth; the card stores frames.
  const toMs = (frame: number) => (rate > 0 ? Math.round((frame * 10_000) / rate) / 10 : 0)
  const toFrames = (ms: number) => Math.round((ms * rate) / 1000)
  const signed = (value: number) => (value > 0 ? `+${value}` : String(value))
  const clampSemitones = (value: number) =>
    Math.max(-LIMITS.tuneSemitones, Math.min(LIMITS.tuneSemitones, Math.round(value)))
  const clampCents = (value: number) =>
    Math.max(-LIMITS.tuneCents, Math.min(LIMITS.tuneCents, Math.round(value)))

  return (
    <section ref={root} aria-labelledby={headingId} className="flex grow flex-col">
      <header className="mb-3 flex items-center gap-4">
        {/* The tabs say what the area is for; the slot's name is read out with it. */}
        <h2 id={headingId} className="sr-only">
          {t('trim.title', { name })}
        </h2>
        <ViewTabs
          label={t('trim.tabs')}
          idBase={tabsId}
          value={tab}
          onChange={(next) => {
            setTab(next)
            if (next === 'edit') setEditOpened(true)
          }}
          items={(['trim', 'edit', 'tags'] as const).map((item) => ({
            id: item,
            label: t(`trim.tab.${item}`),
          }))}
        />
      </header>
      {audition.state.error && (
        <Notice tone="error" role="alert" className="mb-2">
          {errorMessage(t, audition.state.error)}
        </Notice>
      )}
      {tab === 'tags' && (
        <div
          role="tabpanel"
          id={`${tabsId}-tags-panel`}
          aria-labelledby={`${tabsId}-tags`}
          className="flex flex-col"
        >
          <SlotTags
            sampleId={ownValue(set.state.files, record.file.toLowerCase())}
            name={name}
            onTagged={onTagged}
          />
        </div>
      )}
      {editOpened && (
        <div
          role="tabpanel"
          id={`${tabsId}-edit-panel`}
          aria-labelledby={`${tabsId}-edit`}
          hidden={tab !== 'edit'}
        >
          <SampleEditor
            set={set}
            record={record}
            rows={rows}
            actions={actions}
            audition={audition}
            loop={loop}
            onLoopChange={changeLoop}
            onDirtyChange={setEditDirty}
          />
        </div>
      )}
      <div
        role="tabpanel"
        id={`${tabsId}-trim-panel`}
        aria-labelledby={`${tabsId}-trim`}
        hidden={tab !== 'trim'}
      >
        <div className="mb-2 flex min-h-9 items-center gap-1 text-sm">
          <Button
            variant="quiet"
            size="icon"
            aria-label={t('trim.zoomOut')}
            disabled={zoom === ZOOMS[0]}
            onClick={() => setZoom(ZOOMS[Math.max(0, ZOOMS.indexOf(zoom) - 1)])}
            icon={<ZoomOut size={16} aria-hidden />}
          />
          <span aria-live="polite" className="sr-only">
            {t('trim.zoom', { zoom })}
          </span>
          <Button
            variant="quiet"
            size="icon"
            aria-label={t('trim.zoomIn')}
            disabled={zoom === ZOOMS.at(-1)}
            onClick={() => setZoom(ZOOMS[Math.min(ZOOMS.length - 1, ZOOMS.indexOf(zoom) + 1)])}
            icon={<ZoomIn size={16} aria-hidden />}
          />
          <UndoButtons undo={undo} quiet />
          <div className="ml-auto flex items-center gap-2">
            <LoopToggle loop={loop} onChange={changeLoop} />
            <InfoTip label={t('trim.keyboardHelp')}>{t('trim.keyboardHint')}</InfoTip>
          </div>
        </div>
        {/* As tall with the scrollbar as without, so zooming moves nothing under it. */}
        <div
          className={cn(
            'h-[10.625rem] border border-border bg-background',
            zoom > 1 ? 'overflow-x-auto overflow-y-hidden' : 'overflow-hidden',
          )}
        >
          <div ref={track} className="relative h-full" style={{ width: `${zoom * 100}%` }}>
            {peaks ? (
              <svg
                aria-hidden
                viewBox={`0 0 ${peaks.min.length} 100`}
                preserveAspectRatio="none"
                className="absolute inset-0 size-full text-surface-foreground"
              >
                <path d={peaksPath(peaks)} stroke="currentColor" strokeWidth={1} fill="none" />
              </svg>
            ) : (
              <p className="p-3 text-sm text-muted-foreground">
                {failed ? t('trim.noWaveform') : t('trim.loading')}
              </p>
            )}
            <div
              aria-hidden
              className="absolute inset-y-0 left-0 bg-background/70"
              style={{ width: `${(shownStart / Math.max(frames, 1)) * 100}%` }}
            />
            <div
              aria-hidden
              className="absolute inset-y-0 right-0 bg-background/70"
              style={{ width: `${(1 - shownEnd / Math.max(frames, 1)) * 100}%` }}
            />
            {frames > 1 && marker('start', shownStart)}
            {frames > 1 && marker('end', shownEnd)}
            <Playhead active={playing} position={audition.actions.position} frames={frames} />
          </div>
        </div>

        {/* Four controls across the full width: trim times, then the two tuning discs. */}
        <div className="mt-3 grid gap-x-6 gap-y-3 sm:grid-cols-2">
          <fieldset className="grid grid-cols-2 gap-3">
            <legend className="sr-only">{t('trim.trimLegend')}</legend>
            {(['start', 'end'] as const).map((which) => (
              <label key={which} className={labelClass}>
                {t(`trim.${which}Ms`)}
                <input
                  type="number"
                  className={inputClass}
                  min={0}
                  max={toMs(frames)}
                  step={0.1}
                  value={toMs(which === 'start' ? shownStart : shownEnd)}
                  onChange={(event) => {
                    const value = event.target.valueAsNumber
                    if (Number.isFinite(value)) commit(which, toFrames(value))
                  }}
                />
              </label>
            ))}
            {trimmedFrames > LIMITS.patchSamplerMaxFrames && (
              <p className="col-span-2 text-sm text-info">{t('trim.tooLongForPatchSampler')}</p>
            )}
          </fieldset>
          <fieldset className="grid grid-cols-2 gap-3">
            <legend className="sr-only">{t('trim.tuneLegend')}</legend>
            {(
              [
                [
                  'semitones',
                  semitones,
                  LIMITS.tuneSemitones,
                  (value: number) =>
                    actions.tune(
                      record.slot,
                      clampSemitones(value),
                      clampCents(cents),
                      from('semitones'),
                    ),
                ],
                [
                  'cents',
                  cents,
                  LIMITS.tuneCents,
                  (value: number) =>
                    actions.tune(
                      record.slot,
                      clampSemitones(semitones),
                      clampCents(value),
                      from('cents'),
                    ),
                ],
              ] as const
            ).map(([which, value, limit, change]) => (
              <div
                key={which}
                className="flex items-center gap-3"
                onPointerDownCapture={(event) => {
                  press.current = event.timeStamp
                }}
                onPointerUp={() => {
                  press.current = undefined
                }}
                onPointerCancel={() => {
                  press.current = undefined
                }}
                onKeyDownCapture={() => {
                  press.current = undefined
                }}
              >
                <Knob
                  id={`${headingId}-${which}`}
                  size={48}
                  min={-limit}
                  max={limit}
                  value={value}
                  onValueChange={change}
                  aria-valuetext={t(`trim.${which}Value`, { count: value, value: signed(value) })}
                  aria-describedby={`${headingId}-tune`}
                />
                <div className="flex flex-col">
                  <label
                    htmlFor={`${headingId}-${which}`}
                    className="text-sm text-muted-foreground"
                  >
                    {t(which === 'semitones' ? 'trim.transpose' : 'trim.cents')}
                  </label>
                  <output
                    htmlFor={`${headingId}-${which}`}
                    aria-hidden
                    className="font-mono text-base tabular-nums"
                  >
                    {signed(value)}
                  </output>
                </div>
              </div>
            ))}
            <span id={`${headingId}-tune`} hidden>
              {t('trim.transposeHint')}
            </span>
          </fieldset>
        </div>
      </div>
      {/* Edit audio has its own Play, for the edit as it stands. */}
      {tab !== 'edit' && (
        <div className="sticky bottom-0 z-10 -mx-4 mt-auto -mb-4 border-t border-border bg-surface px-4 py-2">
          <Button
            className="min-w-36 justify-center"
            icon={playing ? <Square size={16} aria-hidden /> : <Play size={16} aria-hidden />}
            onClick={playTrim}
          >
            {playing ? t('audition.stop') : t('trim.auditionTrim')}
          </Button>
        </div>
      )}
      <ConfirmDialog
        open={confirming}
        title={t('sampleEdit.confirmTitle')}
        confirmLabel={t('sampleEdit.confirmDiscard')}
        closeLabel={t('sampleEdit.confirmKeep')}
        onCancel={() => setConfirming(false)}
        onConfirm={() => {
          setConfirming(false)
          onClose()
        }}
      >
        {t('sampleEdit.confirmBody')}
      </ConfirmDialog>
    </section>
  )
}
