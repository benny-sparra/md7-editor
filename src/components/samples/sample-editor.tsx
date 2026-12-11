/**
 * Edit audio (docs/plan/sample-editing.md §6): destructive edits to a slot's file or a Library
 * sample, with a selection on the waveform, a toolbar, undo and redo, the list of edits, audition,
 * and saving the result as a new file.
 */
import {
  ChevronDown,
  History,
  Crop,
  Magnet,
  Play,
  Redo2,
  Save,
  Scissors,
  Square,
  Undo2,
  VolumeX,
  ZoomIn,
  ZoomOut,
} from 'lucide-react'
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

import { LoopToggle } from '@/components/samples/loop-toggle'
import { Playhead } from '@/components/samples/playhead'
import type { AuditionController } from '@/components/samples/types'
import type { SetController } from '@/hooks/use-set'
import { useSampleEdit, type EditDraftActions, type SampleEditState } from '@/hooks/use-sample-edit'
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
import { IconButton } from '@/components/ui/icon-button'
import { InfoTip } from '@/components/ui/info-tip'

const BASE_BUCKETS = 720
const ZOOMS = [1, 2, 4, 8, 16, 32]
const SNAP_KEY = 'md7.sampleEdit.snap'

/** The native popover gives light dismiss, Escape and focus return; jsdom lacks it. */
const POPOVER = typeof HTMLElement !== 'undefined' && 'showPopover' in HTMLElement.prototype

type Edge = 'start' | 'end'
/** Small text buttons beside the selection readout. */
const SELECTION_BUTTON =
  'rounded-xs px-1.5 py-0.5 text-xs text-foreground underline-offset-2 hover:bg-raised hover:underline'
/** The edit toolbar, in order: one tab stop moved with the arrow keys. */
const TOOLS = [
  'play',
  'undo',
  'redo',
  'crop',
  'delete',
  'silence',
  'effects',
  'zoomOut',
  'zoomIn',
  'snap',
] as const
type Tool = (typeof TOOLS)[number]
/** The Effects menu, as in Audacity: with nothing selected, an effect applies to the whole file. */
const EFFECTS = ['fadeIn', 'fadeOut', 'fade', 'gain', 'normalise', 'reverse', 'dc', 'mono'] as const
type Effect = (typeof EFFECTS)[number]
type FormEffect = 'fade' | 'gain' | 'normalise'

const isForm = (effect: Effect): effect is FormEffect =>
  effect === 'fade' || effect === 'gain' || effect === 'normalise'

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

interface EditorShared {
  audition: AuditionController
  /** Whether Play loops; shared with the trim tab. */
  loop: boolean
  onLoopChange: (loop: boolean) => void
  onDirtyChange: (dirty: boolean) => void
}

interface SampleEditorProps extends EditorShared {
  set: SetController
  record: SlotRecord
  rows: SlotsState['rows']
  actions: SlotsActions
}

/** Edit a slot's file, offering the other slots that use it when saving. */
export function SampleEditor({
  set,
  record,
  rows,
  actions: slotActions,
  ...shared
}: SampleEditorProps) {
  const { t } = useTranslation()
  const edit = useSampleEdit(set, record, slotActions)
  const [others, setOthers] = useState<SlotNumber[]>([])
  const sharing = rows.filter(
    (row) =>
      row.slot !== record.slot && row.record?.file.toLowerCase() === record.file.toLowerCase(),
  )
  const trim = useMemo(
    () => ({ start: record.start, end: record.end, frames: record.frames, key: record.file }),
    [record.end, record.file, record.frames, record.start],
  )

  const save = async () => {
    const result = await edit.actions.save([record.slot, ...others])
    if (!result) return null
    setOthers([])
    const reset = result.trimReset.length
      ? ` ${t('sampleEdit.trimReset', {
          count: result.trimReset.length,
          slots: result.trimReset.join(', '),
        })}`
      : ''
    return `${t('sampleEdit.savedAs', { path: result.path })}${reset}`
  }

  return (
    <AudioEditor
      edit={edit}
      kind="slot"
      playKey={`edit:${record.slot}`}
      trim={trim}
      onSave={save}
      {...shared}
    >
      {sharing.length > 0 && (
        <fieldset className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
          <legend className="float-left mr-2 text-muted-foreground">
            {t('sampleEdit.otherSlots')}
          </legend>
          {sharing.map((row) => (
            <label key={row.slot} className="flex items-center gap-2">
              <input
                type="checkbox"
                className="size-4 accent-accent"
                checked={others.includes(row.slot)}
                onChange={(event) =>
                  setOthers((list) =>
                    event.target.checked
                      ? [...list, row.slot]
                      : list.filter((slot) => slot !== row.slot),
                  )
                }
              />
              {t('sampleEdit.otherSlot', { slot: row.slot })}
            </label>
          ))}
        </fieldset>
      )}
    </AudioEditor>
  )
}

interface AudioEditorProps extends EditorShared {
  edit: { state: SampleEditState; actions: EditDraftActions }
  /** What is being edited, which picks the wording: a slot's file or a Library sample. */
  kind: 'slot' | 'library'
  /** The audition key while the edit plays. */
  playKey: string
  /**
   * A trim in the frames of the file being edited, outlined on the waveform and selected when the
   * audio with that `key` loads; end 0 is the end of the file. Null for none.
   */
  trim: (FrameRange & { frames: number; key: string }) | null
  /** Saves the edit. Resolves what to announce, or null when it failed. */
  onSave: () => Promise<string | null>
  /** Choices shown above the save bar. */
  children?: ReactNode
}

/**
 * The editor itself: a selection on the waveform, a toolbar, undo and redo, the list of edits,
 * audition, and saving through `onSave`.
 */
export function AudioEditor({
  edit: { state, actions },
  kind,
  playKey,
  trim,
  onSave,
  children,
  audition,
  loop,
  onLoopChange,
  onDirtyChange,
}: AudioEditorProps) {
  const { t, i18n } = useTranslation()
  const id = useId()
  const [selection, setSelection] = useState<FrameRange | null>(null)
  const [drag, setDrag] = useState<{ edge: Edge | 'new'; anchor: number; frame: number } | null>(
    null,
  )
  const [snap, setSnap] = useState(readSnap)
  const [zoom, setZoom] = useState(1)
  const [message, setMessage] = useState('')
  const [issue, setIssue] = useState<EditIssueCode | null>(null)
  const [toolFocus, setToolFocus] = useState(0)
  const [menuOpen, setMenuOpen] = useState(false)
  const [historyOpen, setHistoryOpen] = useState(false)
  const [form, setForm] = useState<FormEffect | null>(null)
  const track = useRef<HTMLDivElement>(null)
  const toolbar = useRef<HTMLDivElement>(null)
  const menu = useRef<HTMLDivElement>(null)
  const dialog = useRef<HTMLDialogElement>(null)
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
    if (state.status !== 'ready' || !trim || preselected.current === trim.key) return
    preselected.current = trim.key
    const whole = trim.start === 0 && trim.end === 0
    setSelection(
      whole || frames !== trim.frames
        ? null
        : { start: trim.start, end: trim.end === 0 ? frames : trim.end },
    )
  }, [frames, trim, state.status])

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
  const whole = { start: 0, end: frames }
  const zoomAt = ZOOMS.indexOf(zoom)

  /** The id of the text saying why a control does nothing now, or null when it is available. */
  const why = (control: Tool | Effect): string | null => {
    if ((control === 'crop' || control === 'delete' || control === 'silence') && !selected) {
      return `${id}-needs-selection`
    }
    if (control === 'mono' && render.length < 2) return `${id}-mono`
    if (control === 'undo' && !state.canUndo) return `${id}-no-undo`
    if (control === 'redo' && !state.canRedo) return `${id}-no-redo`
    if (control === 'zoomOut' && zoomAt === 0) return `${id}-zoom-min`
    if (control === 'zoomIn' && zoomAt === ZOOMS.length - 1) return `${id}-zoom-max`
    return null
  }

  const playing = audition.state.playing === playKey
  const play = () => {
    if (playing) {
      audition.actions.stop()
      return
    }
    void audition.actions.playBytes(playKey, encodeMd7Wav(render, rate, { dither: false }), {
      loop,
    })
  }

  // A looping play can't swap its audio, so an edit, undo or redo restarts it on the new result.
  const playedRender = useRef(render)
  useEffect(() => {
    if (playedRender.current === render) return
    playedRender.current = render
    if (!playing || !loop) return
    void audition.actions.playBytes(playKey, encodeMd7Wav(render, rate, { dither: false }), {
      loop: true,
    })
  }, [render, playing, loop, audition.actions, playKey, rate])

  const effectsButton = () => document.getElementById(`${id}-effects`)

  const closeMenu = () => {
    if (POPOVER) menu.current?.hidePopover()
    else setMenuOpen(false)
  }

  const closeDialog = () => {
    const element = dialog.current
    if (element?.close) element.close()
    else {
      element?.removeAttribute('open')
      setForm(null)
      effectsButton()?.focus()
    }
  }

  useEffect(() => {
    const element = dialog.current
    if (!form || !element || element.open) return
    if (element.showModal) element.showModal()
    else element.setAttribute('open', '')
    element.querySelector<HTMLElement>('input, select')?.focus()
  }, [form])

  const onEffect = (effect: Effect) => {
    if (why(effect)) return
    closeMenu()
    if (isForm(effect)) {
      setForm(effect)
      return
    }
    const target = range ?? whole
    switch (effect) {
      case 'fadeIn':
      case 'fadeOut':
        run({
          kind: 'fade',
          range: target,
          direction: effect === 'fadeIn' ? 'in' : 'out',
          curve: 'linear',
        })
        break
      case 'reverse':
        run(range ? { kind: 'reverse', range } : { kind: 'reverse' })
        break
      case 'dc':
      case 'mono':
        run({ kind: effect })
        break
    }
    effectsButton()?.focus()
  }

  const onTool = (tool: Tool) => {
    if (why(tool)) return
    switch (tool) {
      case 'play':
        play()
        return
      case 'undo':
        undo()
        return
      case 'redo':
        redo()
        return
      case 'crop':
      case 'delete':
      case 'silence':
        if (range) run({ kind: tool, range })
        return
      case 'zoomOut':
        setZoom(ZOOMS[zoomAt - 1])
        return
      case 'zoomIn':
        setZoom(ZOOMS[zoomAt + 1])
        return
      case 'snap':
        setSnap(!snap)
        writeSnap(!snap)
        return
      case 'effects':
        if (!POPOVER) setMenuOpen(!menuOpen)
    }
  }

  const TOOL_ICONS: Record<Exclude<Tool, 'effects'>, ReactNode> = {
    play: playing ? <Square size={16} aria-hidden /> : <Play size={16} aria-hidden />,
    undo: <Undo2 size={16} aria-hidden />,
    redo: <Redo2 size={16} aria-hidden />,
    crop: <Crop size={16} aria-hidden />,
    delete: <Scissors size={16} aria-hidden />,
    silence: <VolumeX size={16} aria-hidden />,
    zoomOut: <ZoomOut size={16} aria-hidden />,
    zoomIn: <ZoomIn size={16} aria-hidden />,
    snap: <Magnet size={16} aria-hidden />,
  }
  const toolLabel = (tool: Exclude<Tool, 'effects'>) => {
    switch (tool) {
      case 'play':
        return playing ? t('audition.stop') : t('sampleEdit.play')
      case 'undo':
      case 'redo':
        return t(`sampleEdit.${tool}`)
      case 'zoomOut':
      case 'zoomIn':
        return t(`trim.${tool}`)
      case 'snap':
        return t('sampleEdit.snap')
      default:
        return t(`sampleEdit.tool.${tool}`)
    }
  }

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

  const menuItems = () =>
    Array.from(menu.current?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]') ?? [])
  const onMenuKey = (event: KeyboardEvent<HTMLDivElement>) => {
    const items = menuItems()
    const at = items.indexOf(document.activeElement as HTMLButtonElement)
    const move: Record<string, number> = {
      ArrowDown: (at + 1) % items.length,
      ArrowUp: (at - 1 + items.length) % items.length,
      Home: 0,
      End: items.length - 1,
    }
    if (event.key in move) {
      event.preventDefault()
      items[move[event.key]!]?.focus()
    } else if (event.key === 'Escape' && !POPOVER) {
      setMenuOpen(false)
      effectsButton()?.focus()
    }
  }

  const effectLabel = (effect: Effect) => t(`sampleEdit.tool.${effect}`)

  const fields: Record<
    FormEffect,
    { title: string; body: ReactNode; toOp: (data: FormData) => EditOp }
  > = {
    fade: {
      title: t('sampleEdit.fadeTitle'),
      body: (
        <>
          <label className={labelClass}>
            {t('sampleEdit.fadeDirection')}
            <select name="direction" className={inputClass} defaultValue="out">
              <option value="in">{t('sampleEdit.tool.fadeIn')}</option>
              <option value="out">{t('sampleEdit.tool.fadeOut')}</option>
            </select>
          </label>
          <label className={labelClass}>
            {t('sampleEdit.fadeCurve')}
            <select name="curve" className={inputClass} defaultValue="equal-power">
              <option value="linear">{t('sampleEdit.curve.linear')}</option>
              <option value="equal-power">{t('sampleEdit.curve.equal-power')}</option>
            </select>
          </label>
        </>
      ),
      toOp: (data) => ({
        kind: 'fade',
        range: range ?? whole,
        direction: data.get('direction') === 'in' ? 'in' : 'out',
        curve: data.get('curve') === 'linear' ? 'linear' : 'equal-power',
      }),
    },
    gain: {
      title: t('sampleEdit.gainTitle'),
      body: (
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
        </label>
      ),
      toOp: (data) => ({ kind: 'gain', ...(range && { range }), db: Number(data.get('db')) }),
    },
    normalise: {
      title: t('sampleEdit.normaliseTitle'),
      body: (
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
        </label>
      ),
      toOp: (data) => ({
        kind: 'normalise',
        ...(range && { range }),
        peakDb: Number(data.get('peakDb')),
      }),
    },
  }

  // Ctrl or Command + Z anywhere in the editor, except in a field, which has its own undo.
  // As in Audacity: Ctrl or Command + A selects all and Escape clears the selection.
  onUndoKey.current = (event: globalThis.KeyboardEvent) => {
    const target = event.target as HTMLElement
    if (target.closest('input, select, textarea')) return
    const command = event.ctrlKey || event.metaKey
    const key = event.key.toLowerCase()
    if (command && key === 'z') {
      event.preventDefault()
      if (event.shiftKey) redo()
      else undo()
    } else if (command && key === 'a' && !event.shiftKey) {
      event.preventDefault()
      setSelection(whole)
    } else if (key === 'escape' && selected && !target.closest('[role="menu"], dialog')) {
      event.preventDefault()
      setSelection(null)
    }
  }

  const save = async () => {
    if (!state.dirty || state.saving) return
    const saved = await onSave()
    if (saved === null) return
    setIssue(null)
    setMessage(saved)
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
          : t(kind === 'library' ? 'sampleEdit.libraryFailed' : 'sampleEdit.failed')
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

  const trimStart = trim?.frames === frames ? trim.start : null
  const trimEnd = trim?.frames === frames ? (trim.end === 0 ? frames : trim.end) : null
  const error = issue ?? state.error
  const current = form && fields[form]

  return (
    <div ref={root} role="group" aria-label={t('trim.tab.edit')} className="flex flex-col gap-2">
      {error && (
        <Notice tone="error" role="alert">
          {errorMessage(t, error)}
        </Notice>
      )}
      <div className="flex min-h-9 items-center gap-2">
        <div
          ref={toolbar}
          role="toolbar"
          tabIndex={-1}
          aria-label={t('sampleEdit.toolbar')}
          onKeyDown={onToolbarKey}
          onFocus={(event) => {
            const index = TOOLS.indexOf((event.target as HTMLElement).dataset.tool as Tool)
            if (index >= 0) setToolFocus(index)
          }}
          className="flex min-w-0 flex-1 flex-wrap items-center gap-1"
        >
          {TOOLS.map((tool, index) => {
            const reason = why(tool)
            const common = {
              'data-tool': tool,
              tabIndex: index === toolFocus ? 0 : -1,
              'aria-disabled': reason ? true : undefined,
              'aria-describedby': reason ?? undefined,
              onClick: () => onTool(tool),
            }
            if (tool === 'effects') {
              return (
                <Button
                  key={tool}
                  id={`${id}-effects`}
                  {...common}
                  variant="quiet"
                  aria-haspopup="menu"
                  aria-expanded={menuOpen}
                  aria-controls={`${id}-menu`}
                  popoverTarget={POPOVER ? `${id}-menu` : undefined}
                  className="mx-2"
                >
                  {t('sampleEdit.effects')}
                  <ChevronDown size={14} aria-hidden />
                </Button>
              )
            }
            return (
              <IconButton
                key={tool}
                {...common}
                variant="quiet"
                size="icon"
                label={toolLabel(tool)}
                icon={TOOL_ICONS[tool]}
                aria-pressed={tool === 'snap' ? snap : undefined}
                className={cn(
                  (tool === 'undo' || tool === 'crop' || tool === 'zoomOut') && 'ml-3',
                  tool === 'snap' && snap && 'text-glow',
                  reason && 'opacity-50',
                )}
              />
            )
          })}
        </div>
        <div className="ml-auto flex items-center gap-2">
          <LoopToggle loop={loop} onChange={onLoopChange} />
          <InfoTip label={t('sampleEdit.helpLabel')}>
            {t('sampleEdit.help')}
            {trim && ` ${t('sampleEdit.helpTrim')}`}
          </InfoTip>
        </div>
      </div>
      <div
        ref={menu}
        id={`${id}-menu`}
        popover={POPOVER ? 'auto' : undefined}
        hidden={!POPOVER && !menuOpen}
        role="menu"
        tabIndex={-1}
        aria-label={t('sampleEdit.effects')}
        onToggle={(event) => {
          const opened = event.newState === 'open'
          setMenuOpen(opened)
          if (opened) menuItems()[0]?.focus()
        }}
        onKeyDown={onMenuKey}
        className="info-tip min-w-44 rounded-sm border border-border-strong bg-raised py-1"
      >
        {EFFECTS.map((effect) => {
          const reason = why(effect)
          return (
            <button
              key={effect}
              type="button"
              role="menuitem"
              tabIndex={-1}
              aria-disabled={reason ? true : undefined}
              aria-describedby={reason ?? undefined}
              onClick={() => onEffect(effect)}
              className={cn(
                'block w-full px-3 py-1.5 text-left text-sm hover:bg-raised-hover focus-visible:bg-raised-hover',
                reason && 'text-muted-foreground',
              )}
            >
              {effectLabel(effect)}
            </button>
          )
        })}
      </div>

      <div className="overflow-x-auto border border-border bg-background">
        <div
          ref={track}
          className="relative h-40 cursor-crosshair touch-none"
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
              className="pointer-events-none absolute inset-y-0 border-x border-glow"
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
          <Playhead active={playing} position={audition.actions.position} frames={frames} />
        </div>
      </div>

      {state.clips && (
        <Notice tone="warning" role="note">
          {t('sampleEdit.clips')}
        </Notice>
      )}
      {frames > LIMITS.patchSamplerMaxFrames && (
        <p className="text-xs text-info">{t('sampleEdit.tooLong')}</p>
      )}
      {children}

      {/* One bar: the selection on the left, what happened in the middle, the edit's fate on the right.
          Its padding brings the tab to the height of Trim and tune, so switching doesn't jump. */}
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 py-3">
        <div className="flex items-center gap-1">
          {selected && (
            <p className="mr-1 font-mono text-xs whitespace-nowrap">
              {t('sampleEdit.selectionRange', {
                start: ms(selected.start),
                end: ms(selected.end),
                length: ms(selected.end - selected.start),
              })}
            </p>
          )}
          <button
            type="button"
            aria-keyshortcuts="Control+A Meta+A"
            className={SELECTION_BUTTON}
            onClick={() => setSelection(whole)}
          >
            {t('sampleEdit.selectAll')}
          </button>
          {selected && (
            <button
              type="button"
              aria-label={t('sampleEdit.clearSelection')}
              aria-keyshortcuts="Escape"
              className={SELECTION_BUTTON}
              onClick={() => setSelection(null)}
            >
              {t('sampleEdit.clear')}
            </button>
          )}
        </div>
        <p role="status" className="min-w-0 flex-1 truncate text-xs text-muted-foreground">
          {message}
        </p>
        <div className="flex items-center gap-2">
          <Button
            variant="quiet"
            aria-expanded={historyOpen}
            aria-controls={`${id}-history`}
            icon={<History size={16} aria-hidden />}
            onClick={() => setHistoryOpen(!historyOpen)}
          >
            {t('sampleEdit.history', { count: state.edits.length })}
          </Button>
          <Button
            variant="quiet"
            aria-disabled={!state.dirty ? true : undefined}
            aria-describedby={state.dirty ? undefined : `${id}-nothing`}
            onClick={discard}
          >
            {t('sampleEdit.discard')}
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
        </div>
      </div>

      <div id={`${id}-history`} hidden={!historyOpen} className="text-sm">
        {state.edits.length > 0 ? (
          <ol className="list-decimal pl-5">
            {state.edits.map((op, index) => (
              <li key={index}>
                {index < state.savedCount
                  ? t('sampleEdit.savedEdit', { edit: describe(op) })
                  : describe(op)}
              </li>
            ))}
          </ol>
        ) : (
          <p className="text-muted-foreground">{t('sampleEdit.noEdits')}</p>
        )}
      </div>

      {(
        [
          ['needs-selection', t('sampleEdit.needsSelection')],
          ['mono', t('sampleEdit.alreadyMono')],
          ['no-undo', t('sampleEdit.nothingToUndo')],
          ['no-redo', t('sampleEdit.nothingToRedo')],
          ['zoom-min', t('sampleEdit.zoomedOut')],
          ['zoom-max', t('sampleEdit.zoomedIn')],
          [
            'save-hint',
            t(kind === 'library' ? 'sampleEdit.librarySaveHint' : 'sampleEdit.saveHint'),
          ],
          ['nothing', t('sampleEdit.nothingToSave')],
        ] as const
      ).map(([key, text]) => (
        <span key={key} id={`${id}-${key}`} hidden>
          {text}
        </span>
      ))}

      <dialog
        ref={dialog}
        aria-label={current?.title}
        onClose={() => {
          setForm(null)
          effectsButton()?.focus()
        }}
        {...{ closedby: 'any' }}
        className="m-auto max-h-[calc(100dvh-2rem)] w-[min(20rem,calc(100vw-1rem))] flex-col overflow-hidden rounded-sm border border-black/60 bg-surface p-0 text-foreground shadow-[0_18px_40px_rgb(0_0_0/0.55)] backdrop:bg-black/60 open:flex"
      >
        {current && (
          <form
            key={form}
            className="flex min-h-0 flex-col"
            onSubmit={(event: FormEvent<HTMLFormElement>) => {
              event.preventDefault()
              if (run(current.toOp(new FormData(event.currentTarget)))) closeDialog()
            }}
          >
            <h3 className="px-4 pt-4 pb-3 text-base text-heading">{current.title}</h3>
            <div className="relative flex min-h-0 flex-col gap-3 overflow-y-auto px-4 py-1">
              {current.body}
            </div>
            <div className="flex justify-end gap-2 px-4 pt-3 pb-4">
              <Button onClick={closeDialog}>{t('sampleEdit.cancel')}</Button>
              <Button
                variant="primary"
                onClick={(event) => event.currentTarget.form?.requestSubmit()}
              >
                {t('sampleEdit.apply')}
              </Button>
            </div>
          </form>
        )}
      </dialog>
    </div>
  )
}
