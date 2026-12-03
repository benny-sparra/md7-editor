/**
 * Edit audio (docs/plan/sample-editing.md §6): destructive edits to a slot's file, with a
 * selection on the waveform, a toolbar, undo and redo, the list of edits, audition, and saving the
 * result as a new file.
 */
import { Play, Redo2, Save, Square, Undo2, X, ZoomIn, ZoomOut } from 'lucide-react'
import {
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent,
  type PointerEvent,
  type ReactNode,
} from 'react'
import { useTranslation } from 'react-i18next'

import type { AuditionController } from '@/components/samples/types'
import type { CardController } from '@/hooks/use-card'
import { useSampleEdit } from '@/hooks/use-sample-edit'
import type { SlotsActions, SlotsState } from '@/hooks/use-slots'
import { LIMITS, type SlotNumber, type SlotRecord } from '@/lib/card/types'
import { snapToZeroCrossing, type EditIssueCode } from '@/lib/wav/edit'
import { channelPeaks, peaksPath } from '@/lib/wav/peaks'
import type { EditOp, FrameRange } from '@/lib/wav/types'
import { encodeMd7Wav } from '@/lib/wav/write'
import { cn } from '@/lib/utils'
import { formatNumber, framesToMs } from '@/components/format'
import { errorMessage } from '@/components/messages'
import { Button, Notice, inputClass, labelClass } from '@/components/ui/controls'

const BASE_BUCKETS = 720
const ZOOMS = [1, 2, 4, 8, 16, 32]
const SNAP_KEY = 'md7.sampleEdit.snap'

/** The native popover gives light dismiss, Escape and focus return; jsdom lacks it. */
const POPOVER = typeof HTMLElement !== 'undefined' && 'showPopover' in HTMLElement.prototype

type Edge = 'start' | 'end'
type Tool =
  | 'crop'
  | 'delete'
  | 'silence'
  | 'fade'
  | 'gain'
  | 'normalise'
  | 'reverse'
  | 'dc'
  | 'mono'
  | 'undo'
  | 'redo'
type FormTool = 'fade' | 'gain' | 'normalise'

const RANGE_TOOLS = new Set<Tool>(['crop', 'delete', 'silence', 'fade'])
const FORM_TOOLS = new Set<Tool>(['fade', 'gain', 'normalise'])

function readSnap(): boolean {
  try {
    return globalThis.localStorage?.getItem(SNAP_KEY) === 'true'
  } catch {
    return false
  }
}

function writeSnap(value: boolean) {
  try {
    globalThis.localStorage?.setItem(SNAP_KEY, String(value))
  } catch {
    // A per-viewer convenience: without storage it is simply forgotten.
  }
}

interface SampleEditorProps {
  card: CardController
  record: SlotRecord
  rows: SlotsState['rows']
  actions: SlotsActions
  audition: AuditionController
  onDirtyChange: (dirty: boolean) => void
}

export function SampleEditor({
  card,
  record,
  rows,
  actions: slotActions,
  audition,
  onDirtyChange,
}: SampleEditorProps) {
  const { t, i18n } = useTranslation()
  const id = useId()
  const { state, actions } = useSampleEdit(card, record, slotActions)
  const [selection, setSelection] = useState<FrameRange | null>(null)
  const [drag, setDrag] = useState<{ edge: Edge | 'new'; anchor: number; frame: number } | null>(
    null,
  )
  const [snap, setSnap] = useState(readSnap)
  const [zoom, setZoom] = useState(1)
  const [message, setMessage] = useState('')
  const [issue, setIssue] = useState<EditIssueCode | null>(null)
  const [others, setOthers] = useState<SlotNumber[]>([])
  const [toolFocus, setToolFocus] = useState(0)
  const [openForm, setOpenForm] = useState<FormTool | null>(null)
  const track = useRef<HTMLDivElement>(null)
  const toolbar = useRef<HTMLDivElement>(null)
  const preselected = useRef<string | null>(null)
  const root = useRef<HTMLDivElement>(null)
  const onUndoKey = useRef<(event: globalThis.KeyboardEvent) => void>(() => {})
  const { frames, sampleRate: rate, render } = state

  useEffect(() => onDirtyChange(state.dirty), [onDirtyChange, state.dirty])

  const ready = state.status === 'ready'
  useEffect(() => {
    const element = root.current
    if (!ready || !element) return
    const listener = (event: globalThis.KeyboardEvent) => onUndoKey.current(event)
    element.addEventListener('keydown', listener)
    return () => element.removeEventListener('keydown', listener)
  }, [ready])

  // The trim is pre-selected when the audio loads, so cropping to it is one action (§10).
  useEffect(() => {
    if (state.status !== 'ready' || preselected.current === record.file) return
    preselected.current = record.file
    const whole = record.start === 0 && record.end === 0
    setSelection(
      whole || frames !== record.frames
        ? null
        : { start: record.start, end: record.end === 0 ? frames : record.end },
    )
  }, [frames, record, state.status])

  const peaks = useMemo(() => channelPeaks(render, BASE_BUCKETS * zoom), [render, zoom])
  const ms = (frame: number) => formatNumber(framesToMs(frame, rate), i18n.language)
  const valueText = (frame: number) =>
    t('trim.valueText', { ms: ms(frame), frames: formatNumber(frame, i18n.language) })

  // A selection left outside the audio by an undo no longer applies.
  const selected = selection && selection.end <= frames ? selection : null
  const shown = (() => {
    if (!drag) return selected
    if (drag.edge === 'new') {
      const start = Math.min(drag.anchor, drag.frame)
      const end = Math.max(drag.anchor, drag.frame)
      return end > start ? { start, end } : null
    }
    if (!selected) return null
    return drag.edge === 'start'
      ? { start: drag.frame, end: selected.end }
      : { start: selected.start, end: drag.frame }
  })()

  const clampFrame = (frame: number) => Math.min(Math.max(0, Math.round(frame)), frames)
  const frameAt = (clientX: number) => {
    const box = track.current?.getBoundingClientRect()
    if (!box || box.width === 0) return 0
    return clampFrame(((clientX - box.left) / box.width) * frames)
  }
  const snapped = (frame: number) => (snap ? snapToZeroCrossing(render, frame) : frame)

  const setEdge = (edge: Edge, frame: number, from?: number) => {
    if (!selected) return
    const limit = (value: number) =>
      edge === 'start'
        ? Math.min(Math.max(0, value), selected.end - 1)
        : Math.min(Math.max(selected.start + 1, value), frames)
    const raw = limit(Math.round(frame))
    let value = limit(snapped(raw))
    // A key press that snaps back to where the edge was would never move: keep the raw step.
    if (value === from) value = raw
    setSelection(edge === 'start' ? { ...selected, start: value } : { ...selected, end: value })
  }

  const onTrackPointer = {
    onPointerDown: (event: PointerEvent<HTMLDivElement>) => {
      if (event.target !== event.currentTarget && !(event.target instanceof SVGElement)) return
      event.currentTarget.setPointerCapture?.(event.pointerId)
      const frame = frameAt(event.clientX)
      setDrag({ edge: 'new', anchor: frame, frame })
    },
    onPointerMove: (event: PointerEvent<HTMLDivElement>) => {
      if (drag?.edge !== 'new') return
      setDrag({ ...drag, frame: frameAt(event.clientX) })
    },
    onPointerUp: () => {
      if (drag?.edge !== 'new') return
      setDrag(null)
      const start = snapped(Math.min(drag.anchor, drag.frame))
      const end = snapped(Math.max(drag.anchor, drag.frame))
      setSelection(end > start ? { start, end } : null)
    },
    onPointerCancel: () => setDrag(null),
  }

  const edgeHandlers = (edge: Edge) => ({
    onPointerDown: (event: PointerEvent<HTMLDivElement>) => {
      event.stopPropagation()
      event.currentTarget.setPointerCapture?.(event.pointerId)
      event.currentTarget.focus()
      setDrag({ edge, anchor: 0, frame: frameAt(event.clientX) })
    },
    onPointerMove: (event: PointerEvent<HTMLDivElement>) => {
      if (drag?.edge !== edge) return
      setDrag({ edge, anchor: 0, frame: frameAt(event.clientX) })
    },
    onPointerUp: (event: PointerEvent<HTMLDivElement>) => {
      event.stopPropagation()
      if (drag?.edge !== edge) return
      setDrag(null)
      setEdge(edge, drag.frame)
    },
    onPointerCancel: () => setDrag(null),
  })

  const onEdgeKey = (edge: Edge, event: KeyboardEvent<HTMLDivElement>) => {
    if (!selected) return
    const fine = Math.max(1, Math.round(frames / 1000))
    const coarse = Math.max(1, Math.round(frames / 20))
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
    const current = selected[edge]
    setEdge(edge, current + step * (event.shiftKey ? 10 : 1), current)
  }

  const edgeSlider = (edge: Edge, frame: number) =>
    shown && (
      <div
        role="slider"
        tabIndex={0}
        aria-label={t(edge === 'start' ? 'sampleEdit.selectionStart' : 'sampleEdit.selectionEnd')}
        aria-valuemin={edge === 'start' ? 0 : shown.start + 1}
        aria-valuemax={edge === 'start' ? shown.end - 1 : frames}
        aria-valuenow={frame}
        aria-valuetext={valueText(frame)}
        onKeyDown={(event) => onEdgeKey(edge, event)}
        {...edgeHandlers(edge)}
        style={{ left: `${(frame / Math.max(frames, 1)) * 100}%` }}
        className="absolute top-0 bottom-0 -ml-2 flex w-4 cursor-ew-resize touch-none justify-center"
      >
        <span aria-hidden className="h-full w-0.5 bg-accent" />
        <span
          aria-hidden
          className={cn(
            'absolute bottom-0 size-3 bg-accent',
            edge === 'start' ? 'left-2' : 'right-2',
          )}
        />
      </div>
    )

  // How an edit reads in the list and in announcements.
  const describe = (op: EditOp): string => {
    const range = 'range' in op ? op.range : undefined
    const where = range
      ? t('sampleEdit.range', { start: ms(range.start), end: ms(range.end) })
      : t('sampleEdit.whole')
    switch (op.kind) {
      case 'gain':
        return t('sampleEdit.op.gain', {
          where,
          db: formatNumber(op.db, i18n.language, 1),
        })
      case 'normalise':
        return t('sampleEdit.op.normalise', {
          where,
          db: formatNumber(op.peakDb, i18n.language, 1),
        })
      case 'fade':
        return t(op.direction === 'in' ? 'sampleEdit.op.fadeIn' : 'sampleEdit.op.fadeOut', {
          where,
        })
      case 'dc':
      case 'mono':
        return t(`sampleEdit.op.${op.kind}`)
      default:
        return t(`sampleEdit.op.${op.kind}`, { where })
    }
  }

  const run = (op: EditOp) => {
    const problem = actions.apply(op)
    setIssue(problem)
    if (problem) return false
    setMessage(t('sampleEdit.applied', { edit: describe(op) }))
    if (op.kind === 'crop' || op.kind === 'delete') setSelection(null)
    return true
  }

  const undo = () => {
    const last = state.edits.at(-1)
    if (!state.canUndo || !last) return
    actions.undo()
    setIssue(null)
    setMessage(t('sampleEdit.undone', { edit: describe(last) }))
  }

  const redo = () => {
    const next = state.nextRedo
    if (!next) return
    actions.redo()
    setIssue(null)
    setMessage(t('sampleEdit.redone', { edit: describe(next) }))
  }

  const range = selected ?? undefined
  const why = (tool: Tool): string | null => {
    if (state.saving) return null
    if (RANGE_TOOLS.has(tool) && !selected) return `${id}-needs-selection`
    if (tool === 'mono' && render.length < 2) return `${id}-mono`
    if (tool === 'undo' && !state.canUndo) return `${id}-no-undo`
    if (tool === 'redo' && !state.canRedo) return `${id}-no-redo`
    return null
  }

  const onTool = (tool: Tool) => {
    if (why(tool)) return
    switch (tool) {
      case 'crop':
      case 'delete':
      case 'silence':
        if (range) run({ kind: tool, range })
        return
      case 'reverse':
        run(range ? { kind: 'reverse', range } : { kind: 'reverse' })
        return
      case 'dc':
      case 'mono':
        run({ kind: tool })
        return
      case 'undo':
        undo()
        return
      case 'redo':
        redo()
        return
      default:
        // The form tools open their popover.
        if (!POPOVER) setOpenForm(openForm === tool ? null : tool)
    }
  }

  const TOOLS: Tool[] = [
    'crop',
    'delete',
    'silence',
    'fade',
    'gain',
    'normalise',
    'reverse',
    'dc',
    'mono',
    'undo',
    'redo',
  ]
  const toolLabel = (tool: Tool) =>
    tool === 'undo'
      ? t('sampleEdit.undo')
      : tool === 'redo'
        ? t('sampleEdit.redo')
        : t(`sampleEdit.tool.${tool}`)

  const onToolbarKey = (event: KeyboardEvent<HTMLDivElement>) => {
    const step = { ArrowLeft: -1, ArrowRight: 1 }[event.key]
    const next =
      event.key === 'Home'
        ? 0
        : event.key === 'End'
          ? TOOLS.length - 1
          : step === undefined
            ? undefined
            : (toolFocus + step + TOOLS.length) % TOOLS.length
    if (next === undefined) return
    event.preventDefault()
    setToolFocus(next)
    toolbar.current?.querySelectorAll<HTMLButtonElement>('[data-tool]')[next]?.focus()
  }

  const formId = (tool: FormTool) => `${id}-${tool}-form`
  const closeForm = (tool: FormTool) => {
    if (POPOVER) document.getElementById(formId(tool))?.hidePopover()
    else setOpenForm(null)
  }

  const formPanel = (
    tool: FormTool,
    title: string,
    fields: ReactNode,
    toOp: (data: FormData) => EditOp,
  ) => (
    <div
      id={formId(tool)}
      popover={POPOVER ? 'auto' : undefined}
      hidden={!POPOVER && openForm !== tool}
      role="dialog"
      aria-label={title}
      className="info-tip w-64 rounded-sm border border-border-strong bg-raised p-3 text-foreground"
    >
      <form
        className="flex flex-col gap-3"
        onSubmit={(event: FormEvent<HTMLFormElement>) => {
          event.preventDefault()
          if (run(toOp(new FormData(event.currentTarget)))) closeForm(tool)
        }}
      >
        <p className="text-sm text-heading">{title}</p>
        {fields}
        <div className="flex gap-2">
          <Button variant="primary" onClick={(event) => event.currentTarget.form?.requestSubmit()}>
            {t('sampleEdit.apply')}
          </Button>
          <Button onClick={() => closeForm(tool)}>{t('sampleEdit.cancel')}</Button>
        </div>
      </form>
    </div>
  )

  // Ctrl or Command + Z anywhere in the editor, except in a field, which has its own undo.
  onUndoKey.current = (event: globalThis.KeyboardEvent) => {
    if (event.key.toLowerCase() !== 'z' || !(event.ctrlKey || event.metaKey)) return
    if ((event.target as HTMLElement).closest('input, select, textarea')) return
    event.preventDefault()
    if (event.shiftKey) redo()
    else undo()
  }

  const playing = audition.state.playing === `edit:${record.slot}`
  const play = () => {
    if (playing) {
      audition.actions.stop()
      return
    }
    void audition.actions.playBytes(
      `edit:${record.slot}`,
      encodeMd7Wav(render, rate, { dither: false }),
    )
  }

  const sharing = rows.filter(
    (row) =>
      row.slot !== record.slot && row.record?.file.toLowerCase() === record.file.toLowerCase(),
  )

  const save = async () => {
    if (!state.dirty || state.saving) return
    const result = await actions.save([record.slot, ...others])
    if (!result) return
    setOthers([])
    setIssue(null)
    const reset = result.trimReset.length
      ? ` ${t('sampleEdit.trimReset', {
          count: result.trimReset.length,
          slots: result.trimReset.join(', '),
        })}`
      : ''
    setMessage(`${t('sampleEdit.savedAs', { path: result.path })}${reset}`)
  }

  const discard = () => {
    if (!state.dirty) return
    actions.discard()
    setIssue(null)
    setMessage(t('sampleEdit.discarded'))
  }

  if (state.status !== 'ready') {
    const text =
      state.status === 'loading'
        ? t('sampleEdit.loading')
        : state.status === 'unsupported'
          ? t('sampleEdit.unsupported')
          : t('sampleEdit.failed')
    return state.status === 'loading' ? (
      <p role="status" className="text-sm text-muted-foreground">
        {text}
      </p>
    ) : (
      <Notice tone="error" role="alert">
        {state.error ? errorMessage(t, state.error) : text}
      </Notice>
    )
  }

  const trimStart = record.frames === frames ? record.start : null
  const trimEnd = record.frames === frames ? (record.end === 0 ? frames : record.end) : null
  const error = issue ?? state.error

  return (
    <div ref={root} role="group" aria-label={t('trim.tab.edit')} className="flex flex-col gap-3">
      {error && (
        <Notice tone="error" role="alert">
          {errorMessage(t, error)}
        </Notice>
      )}
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <Button
          variant="quiet"
          aria-label={t('trim.zoomOut')}
          disabled={zoom === ZOOMS[0]}
          onClick={() => setZoom(ZOOMS[Math.max(0, ZOOMS.indexOf(zoom) - 1)])}
          icon={<ZoomOut size={16} aria-hidden />}
        />
        <span aria-live="polite">{t('trim.zoom', { zoom })}</span>
        <Button
          variant="quiet"
          aria-label={t('trim.zoomIn')}
          disabled={zoom === ZOOMS.at(-1)}
          onClick={() => setZoom(ZOOMS[Math.min(ZOOMS.length - 1, ZOOMS.indexOf(zoom) + 1)])}
          icon={<ZoomIn size={16} aria-hidden />}
        />
        <span className="mx-1 h-5 w-px bg-border" aria-hidden />
        <Button onClick={() => setSelection({ start: 0, end: frames })}>
          {t('sampleEdit.selectAll')}
        </Button>
        <Button
          variant="quiet"
          icon={<X size={14} aria-hidden />}
          aria-disabled={!selected}
          aria-describedby={selected ? undefined : `${id}-selection`}
          onClick={() => selected && setSelection(null)}
        >
          {t('sampleEdit.clearSelection')}
        </Button>
        <label className="ml-auto flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={snap}
            aria-describedby={`${id}-snap`}
            onChange={(event) => {
              setSnap(event.target.checked)
              writeSnap(event.target.checked)
            }}
            className="size-4 accent-accent"
          />
          {t('sampleEdit.snap')}
        </label>
      </div>
      <p id={`${id}-snap`} className="-mt-2 text-xs text-muted-foreground">
        {t('sampleEdit.snapHint')}
      </p>

      <div className="overflow-x-auto border border-border bg-background">
        <div
          ref={track}
          className="relative h-32 cursor-crosshair touch-none"
          style={{ width: `${zoom * 100}%` }}
          {...onTrackPointer}
        >
          <svg
            aria-hidden
            viewBox={`0 0 ${peaks.min.length} 100`}
            preserveAspectRatio="none"
            className="absolute inset-0 size-full text-surface-foreground"
          >
            <path d={peaksPath(peaks)} stroke="currentColor" strokeWidth={1} fill="none" />
          </svg>
          {trimStart !== null && trimEnd !== null && (
            <div
              aria-hidden
              className="pointer-events-none absolute inset-y-1 border border-dashed border-glow"
              style={{
                left: `${(trimStart / Math.max(frames, 1)) * 100}%`,
                width: `${((trimEnd - trimStart) / Math.max(frames, 1)) * 100}%`,
              }}
            />
          )}
          {shown && (
            <div
              aria-hidden
              className="pointer-events-none absolute inset-y-0 bg-accent/20"
              style={{
                left: `${(shown.start / Math.max(frames, 1)) * 100}%`,
                width: `${((shown.end - shown.start) / Math.max(frames, 1)) * 100}%`,
              }}
            />
          )}
          {shown && edgeSlider('start', shown.start)}
          {shown && edgeSlider('end', shown.end)}
        </div>
      </div>
      <p id={`${id}-selection`} className="text-sm">
        {selected
          ? t('sampleEdit.selection', {
              start: valueText(selected.start),
              end: valueText(selected.end),
              length: ms(selected.end - selected.start),
            })
          : t('sampleEdit.noSelection')}
      </p>
      <p className="-mt-2 text-xs text-muted-foreground">{t('sampleEdit.keyboardHint')}</p>

      <div
        ref={toolbar}
        role="toolbar"
        tabIndex={-1}
        aria-label={t('sampleEdit.toolbar')}
        aria-describedby={`${id}-undo-hint`}
        onKeyDown={onToolbarKey}
        className="flex flex-wrap gap-1.5"
      >
        {TOOLS.map((tool, index) => {
          const reason = why(tool)
          const form = FORM_TOOLS.has(tool) ? (tool as FormTool) : null
          return (
            <Button
              key={tool}
              data-tool={tool}

              tabIndex={index === toolFocus ? 0 : -1}
              onFocus={() => setToolFocus(index)}
              aria-disabled={reason ? true : undefined}
              aria-describedby={reason ?? undefined}
              aria-haspopup={form ? 'dialog' : undefined}
              aria-expanded={form && !POPOVER ? openForm === form : undefined}
              aria-controls={form ? formId(form) : undefined}
              popoverTarget={form && POPOVER && !reason ? formId(form) : undefined}
              icon={
                tool === 'undo' ? (
                  <Undo2 size={14} aria-hidden />
                ) : tool === 'redo' ? (
                  <Redo2 size={14} aria-hidden />
                ) : undefined
              }
              className={cn(tool === 'undo' && 'ml-auto', reason && 'opacity-60')}
              onClick={() => onTool(tool)}
            >
              {toolLabel(tool)}
            </Button>
          )
        })}
      </div>
      <p id={`${id}-undo-hint`} className="-mt-2 text-xs text-muted-foreground">
        {t('sampleEdit.undoHint')}
      </p>
      <span id={`${id}-needs-selection`} hidden>
        {t('sampleEdit.needsSelection')}
      </span>
      <span id={`${id}-mono`} hidden>
        {t('sampleEdit.alreadyMono')}
      </span>
      <span id={`${id}-no-undo`} hidden>
        {t('sampleEdit.nothingToUndo')}
      </span>
      <span id={`${id}-no-redo`} hidden>
        {t('sampleEdit.nothingToRedo')}
      </span>

      {formPanel(
        'fade',
        t('sampleEdit.fadeTitle'),
        <>
          <label className={labelClass}>
            {t('sampleEdit.fadeDirection')}
            <select name="direction" className={inputClass} defaultValue="out">
              <option value="in">{t('sampleEdit.fadeIn')}</option>
              <option value="out">{t('sampleEdit.fadeOut')}</option>
            </select>
          </label>
          <label className={labelClass}>
            {t('sampleEdit.fadeCurve')}
            <select name="curve" className={inputClass} defaultValue="linear">
              <option value="linear">{t('sampleEdit.curve.linear')}</option>
              <option value="equal-power">{t('sampleEdit.curve.equal-power')}</option>
            </select>
          </label>
        </>,
        (data) => ({
          kind: 'fade',
          range: range ?? { start: 0, end: 0 },
          direction: data.get('direction') === 'in' ? 'in' : 'out',
          curve: data.get('curve') === 'equal-power' ? 'equal-power' : 'linear',
        }),
      )}
      {formPanel(
        'gain',
        t('sampleEdit.gainTitle'),
        <label className={labelClass}>
          {t('sampleEdit.gainDb')}
          <input
            name="db"
            type="number"
            step={0.5}
            defaultValue={3}
            required
            className={inputClass}
          />
        </label>,
        (data) => ({ kind: 'gain', ...(range && { range }), db: Number(data.get('db')) }),
      )}
      {formPanel(
        'normalise',
        t('sampleEdit.normaliseTitle'),
        <label className={labelClass}>
          {t('sampleEdit.normaliseDb')}
          <input
            name="peakDb"
            type="number"
            step={0.5}
            max={0}
            defaultValue={-0.3}
            required
            className={inputClass}
          />
        </label>,
        (data) => ({
          kind: 'normalise',
          ...(range && { range }),
          peakDb: Number(data.get('peakDb')),
        }),
      )}

      {state.clips && (
        <Notice tone="warning" role="note">
          {t('sampleEdit.clips')}
        </Notice>
      )}
      {frames > LIMITS.patchSamplerMaxFrames && (
        <p className="text-sm text-info">{t('sampleEdit.tooLong')}</p>
      )}

      <div>
        <h3 className="mb-1 text-sm text-heading">{t('sampleEdit.editsTitle')}</h3>
        {state.edits.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t('sampleEdit.noEdits')}</p>
        ) : (
          <ol className="list-decimal pl-5 text-sm">
            {state.edits.map((op, index) => (
              <li key={index}>
                {index < state.savedCount
                  ? t('sampleEdit.savedEdit', { edit: describe(op) })
                  : describe(op)}
              </li>
            ))}
          </ol>
        )}
      </div>

      {sharing.length > 0 && (
        <fieldset className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
          <legend className="mb-1 text-sm text-heading">{t('sampleEdit.otherSlots')}</legend>
          {sharing.map((row) => (
            <label key={row.slot} className="flex items-center gap-2">
              <input
                type="checkbox"
                className="size-4 accent-accent"
                checked={others.includes(row.slot)}
                onChange={(event) =>
                  setOthers((current) =>
                    event.target.checked
                      ? [...current, row.slot]
                      : current.filter((slot) => slot !== row.slot),
                  )
                }
              />
              {t('sampleEdit.otherSlot', { slot: row.slot })}
            </label>
          ))}
        </fieldset>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <Button
          icon={playing ? <Square size={16} aria-hidden /> : <Play size={16} aria-hidden />}
          onClick={play}
        >
          {playing ? t('audition.stop') : t('sampleEdit.play')}
        </Button>
        <Button
          variant="primary"
          icon={<Save size={16} aria-hidden />}
          aria-disabled={!state.dirty || state.saving ? true : undefined}
          aria-describedby={state.dirty ? `${id}-save-hint` : `${id}-nothing`}
          onClick={() => void save()}
        >
          {state.saving ? t('sampleEdit.saving') : t('sampleEdit.save')}
        </Button>
        <Button
          variant="quiet"
          aria-disabled={!state.dirty ? true : undefined}
          aria-describedby={state.dirty ? undefined : `${id}-nothing`}
          onClick={discard}
        >
          {t('sampleEdit.discard')}
        </Button>
      </div>
      <p id={`${id}-save-hint`} className="text-xs text-muted-foreground">
        {t('sampleEdit.saveHint')}
      </p>
      <span id={`${id}-nothing`} hidden>
        {t('sampleEdit.nothingToSave')}
      </span>
      <p role="status" className="min-h-5 text-sm">
        {message}
      </p>
    </div>
  )
}
