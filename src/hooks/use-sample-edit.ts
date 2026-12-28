/**
 * A draft of destructive edits to some audio (docs/plan/sample-editing.md §4–5): the source audio,
 * the list of edits with undo and redo, the rendered result, and saving it as a new file.
 * `useSampleEdit` edits a slot's file and points the slot at the result; `useLibrarySampleEdit`
 * edits a Library sample and adds the result to the Library beside it.
 *
 * When the audio is an edit saved earlier, the draft starts from that edit's own source with its
 * edits already in the list, so undo can go back past the save without any loss.
 */
import { useCallback, useEffect, useMemo, useState } from 'react'

import { ownValue } from '@/lib/own-value'
import { baseName, parentPath } from '@/lib/card/card-store'
import type { SlotNumber, SlotRecord } from '@/lib/card/types'
import { cardFileName, editedName } from '@/lib/device/card-file-name'
import { useDevice } from '@/lib/device/device-provider'
import { toDeviceErrorCode, type DeviceErrorCode } from '@/lib/device/errors'
import {
  applyEdit,
  checkEdit,
  clips,
  decodePcm16,
  mapTrimThrough,
  needsDither,
  renderEdits,
  type EditIssueCode,
} from '@/lib/wav/edit'
import { readWavInfo } from '@/lib/wav/read'
import type { EditOp, FrameRange, WavInfo } from '@/lib/wav/types'
import { encodeMd7Wav } from '@/lib/wav/write'
import { editedMusic } from '@/lib/workspace/music'
import type { LibrarySample, SampleLibrary } from '@/lib/workspace/types'
import type { SetController } from './use-set'
import type { SlotsActions } from './use-slots'

type SampleEditErrorCode = DeviceErrorCode | EditIssueCode

interface Source {
  /** The unedited audio's file, kept in the Library with the edit. */
  bytes: Uint8Array
  info: WavInfo
  channels: Float32Array[]
  /** What the source is called, for "Made from …". */
  name: string
  /** The edits already in the audio being edited. */
  saved: EditOp[]
}

interface Draft {
  edits: EditOp[]
  /** Edits undone, most recent last. */
  redo: EditOp[]
  render: Float32Array[]
}

export interface SampleEditState {
  /** `unsupported`: the file isn't 16-bit PCM, so it can't be edited. */
  status: 'loading' | 'ready' | 'unsupported' | 'failed'
  sourceName: string | null
  sampleRate: number
  /** Every edit from the source, including those saved before. */
  edits: readonly EditOp[]
  /** How many of `edits` the audio being edited already has. */
  savedCount: number
  canUndo: boolean
  canRedo: boolean
  /** The edit `redo` would put back. */
  nextRedo: EditOp | null
  /** The edits differ from the audio being edited. */
  dirty: boolean
  /** The current result. Empty until loaded. */
  render: readonly Float32Array[]
  frames: number
  /** The result goes past full scale and will clip when saved. */
  clips: boolean
  saving: boolean
  error: SampleEditErrorCode | null
}

/** What every edit draft can do, whatever saving it means. */
export interface EditDraftActions {
  /** Adds an edit. Returns why it can't be applied, or null when it was. */
  apply: (op: EditOp) => EditIssueCode | null
  undo: () => void
  redo: () => void
  /** Goes back to the audio as it is. */
  discard: () => void
}

interface SampleEditSaveResult {
  path: string
  /** Slots whose trim no longer held any audio, so it went back to the whole file. */
  trimReset: SlotNumber[]
}

export interface SampleEditActions extends EditDraftActions {
  /**
   * Saves the result to the Library under a new card path next to the old one, binds that path in
   * the Set and points `slots` at it (the edited slot first), each keeping its pitch with its trim
   * mapped. Resolves null when it failed; the error says why.
   */
  save: (slots: readonly SlotNumber[]) => Promise<SampleEditSaveResult | null>
}

export interface LibrarySampleEditActions extends EditDraftActions {
  /**
   * Adds the result to the Library as a new sample made from the source, with the edited
   * sample's tags. The edited sample stays as it is. Resolves null when it failed; the error says
   * why.
   */
  save: () => Promise<LibrarySample | null>
}

const same = (a: readonly EditOp[], b: readonly EditOp[]) => JSON.stringify(a) === JSON.stringify(b)

const stemOf = (path: string) => baseName(path).replace(/\.[^.]*$/, '')

function decode(bytes: Uint8Array) {
  const header = readWavInfo(bytes, bytes.length)
  if (header.status !== 'ok') return null
  const channels = decodePcm16(bytes, header.info)
  return channels && channels[0].length > 0 ? { info: header.info, channels } : null
}

/**
 * Where to start editing `bytes`, the audio of Library sample `sampleId` (if it has one): from the
 * sample's own source with its edits, when it is an edit saved earlier, else from `bytes` as they
 * are. Null when the audio can't be edited.
 */
async function resolveSource(
  library: SampleLibrary,
  bytes: Uint8Array,
  sampleId: string | undefined,
  name: string,
): Promise<{ source: Source; render: Float32Array[] } | null> {
  const current = decode(bytes)
  if (!current) return null
  let source: Source = { bytes, ...current, name, saved: [] }
  const sample = sampleId ? await library.get(sampleId).catch(() => undefined) : undefined
  if (sample?.derivedFrom) {
    const original = await library.readOriginal(sample.id).catch(() => undefined)
    const parent = original && decode(original)
    const edits = sample.derivedFrom.edits
    if (parent) {
      try {
        // Only trust the recipe if it still gives audio the length of the file being edited.
        if (renderEdits(parent.channels, edits)[0].length === current.info.frames) {
          source = { bytes: original, ...parent, name: sample.derivedFrom.name, saved: edits }
        }
      } catch {
        // A recipe that no longer applies: edit the file as it is.
      }
    }
  } else if (sample) {
    source = { ...source, name: sample.name }
  }
  return { source, render: current.channels }
}

/**
 * The draft shared by both editors. `read` fetches the audio to edit (null when there is none);
 * a new `read` loads afresh. `save` runs a caller's save with the result encoded for the MD-7.
 */
function useEditDraft(
  read: (() => Promise<Uint8Array>) | null,
  sampleId: string | undefined,
  name: string,
  fallbackRate: number,
) {
  const device = useDevice()
  const [status, setStatus] = useState<SampleEditState['status']>('loading')
  const [source, setSource] = useState<Source | null>(null)
  const [draft, setDraft] = useState<Draft | null>(null)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<SampleEditErrorCode | null>(null)

  useEffect(() => {
    let live = true
    setStatus('loading')
    setSource(null)
    setDraft(null)
    setError(null)
    if (!read) {
      setStatus('failed')
      return
    }
    void (async () => {
      let bytes: Uint8Array
      try {
        bytes = await read()
      } catch (failure) {
        if (!live) return
        setError(toDeviceErrorCode(failure))
        setStatus('failed')
        return
      }
      const resolved = await resolveSource(device.library, bytes, sampleId, name)
      if (!live) return
      if (!resolved) {
        setStatus('unsupported')
        return
      }
      setSource(resolved.source)
      setDraft({ edits: [...resolved.source.saved], redo: [], render: resolved.render })
      setStatus('ready')
    })()
    return () => {
      live = false
    }
  }, [device, read, sampleId, name])

  const apply = useCallback(
    (op: EditOp) => {
      if (!draft) return 'edit.empty' as const
      const issue = checkEdit(draft.render[0]?.length ?? 0, op)
      if (issue) return issue
      setError(null)
      setDraft({
        edits: [...draft.edits, op],
        redo: [],
        render: applyEdit(draft.render, op),
      })
      return null
    },
    [draft],
  )

  const undo = useCallback(() => {
    if (!source || !draft || draft.edits.length === 0) return
    const edits = draft.edits.slice(0, -1)
    setDraft({
      edits,
      redo: [...draft.redo, draft.edits[draft.edits.length - 1]],
      render: renderEdits(source.channels, edits),
    })
  }, [draft, source])

  const redo = useCallback(() => {
    if (!draft || draft.redo.length === 0) return
    const op = draft.redo[draft.redo.length - 1]
    setDraft({
      edits: [...draft.edits, op],
      redo: draft.redo.slice(0, -1),
      render: applyEdit(draft.render, op),
    })
  }, [draft])

  const discard = useCallback(() => {
    if (!source) return
    setError(null)
    setDraft({
      edits: [...source.saved],
      redo: [],
      render: renderEdits(source.channels, source.saved),
    })
  }, [source])

  const save = useCallback(
    async <T>(
      write: (result: {
        source: Source
        draft: Draft
        bytes: Uint8Array
        info: WavInfo
      }) => Promise<T>,
    ): Promise<T | null> => {
      if (!source || !draft || saving) return null
      setSaving(true)
      setError(null)
      try {
        const bytes = encodeMd7Wav(draft.render, source.info.sampleRate, {
          dither: needsDither(draft.edits),
        })
        const header = readWavInfo(bytes, bytes.length)
        if (header.status !== 'ok') throw new Error('The encoder wrote an unreadable WAV')
        return await write({ source, draft, bytes, info: header.info })
      } catch (failure) {
        setError(toDeviceErrorCode(failure))
        return null
      } finally {
        setSaving(false)
      }
    },
    [draft, saving, source],
  )

  const state = useMemo<SampleEditState>(() => {
    const render = draft?.render ?? []
    return {
      status,
      sourceName: source?.name ?? null,
      sampleRate: source?.info.sampleRate ?? fallbackRate,
      edits: draft?.edits ?? [],
      savedCount: source?.saved.length ?? 0,
      canUndo: Boolean(draft && draft.edits.length > 0),
      canRedo: Boolean(draft && draft.redo.length > 0),
      nextRedo: draft?.redo.at(-1) ?? null,
      dirty: Boolean(source && draft && !same(draft.edits, source.saved)),
      render,
      frames: render[0]?.length ?? 0,
      clips: clips(render),
      saving,
      error,
    }
  }, [draft, error, fallbackRate, saving, source, status])

  return { state, apply, undo, redo, discard, save }
}

export function useSampleEdit(
  set: SetController,
  record: SlotRecord,
  slotActions: SlotsActions,
): { state: SampleEditState; actions: SampleEditActions } {
  const device = useDevice()
  const { source: audio, files, paths } = set.state
  const { bindSample } = set.actions
  const sampleId = ownValue(files, record.file.toLowerCase())
  const path = sampleId === undefined ? undefined : record.file
  const read = useMemo(() => (path ? () => audio.read(path) : null), [audio, path])
  const {
    state,
    apply,
    undo,
    redo,
    discard,
    save: saveDraft,
  } = useEditDraft(read, sampleId, path ? stemOf(path) : '', record.sample_rate_hz)

  const save = useCallback(
    (slots: readonly SlotNumber[]) =>
      saveDraft(async ({ source, draft: edit, bytes, info }) => {
        if (!path) throw new Error('No file to save beside')
        const folder = parentPath(path)
        const taken = paths.filter((item) => parentPath(item) === folder).map(baseName)
        const newPath = cardFileName(editedName(source.name), folder, taken)
        // The edit keeps the tags of the sample it was made from, as an edit from the Library does.
        const from = sampleId ? await device.library.get(sampleId) : undefined

        const sample = await device.library.add({
          name: stemOf(newPath),
          fileName: baseName(newPath),
          original: source.bytes,
          originalInfo: source.info,
          md7: bytes,
          md7Info: info,
          tags: [...(from?.tags ?? [])],
          music: editedMusic(from?.music),
          derivedFrom: { name: source.name, edits: [...edit.edits] },
        })
        bindSample(newPath, sample.id)

        // The slot's trim is in the frames of its file, which has the saved edits. If undo went
        // back past those, there's no way to carry it over.
        const keepsSaved = same(edit.edits.slice(0, source.saved.length), source.saved)
        const added = edit.edits.slice(source.saved.length)
        const trimReset: SlotNumber[] = []
        await slotActions.asOneStep(async () => {
          for (const slot of slots) {
            const target = set.state.info.slots.find((item) => item.slot === slot)
            if (!target) continue
            const trim: FrameRange = { start: target.start, end: target.end }
            const whole = trim.start === 0 && trim.end === 0
            const mapped = keepsSaved
              ? mapTrimThrough(target.frames, added, trim)
              : { trim: { start: 0, end: 0 }, reset: !whole }
            if (mapped.reset) trimReset.push(slot)
            slotActions.swapAudio(slot, newPath, info, mapped.trim)
          }
        })
        return { path: newPath, trimReset }
      }),
    [bindSample, device, path, paths, sampleId, saveDraft, set.state.info.slots, slotActions],
  )

  const actions = useMemo<SampleEditActions>(
    () => ({ apply, undo, redo, discard, save }),
    [apply, discard, redo, save, undo],
  )
  return { state, actions }
}

export function useLibrarySampleEdit(sample: LibrarySample): {
  state: SampleEditState
  actions: LibrarySampleEditActions
} {
  const device = useDevice()
  const { library } = device
  const read = useCallback(() => library.readMd7(sample.id), [library, sample.id])
  const {
    state,
    apply,
    undo,
    redo,
    discard,
    save: saveDraft,
  } = useEditDraft(read, sample.id, sample.name, sample.md7.info.sampleRate)

  const save = useCallback(
    () =>
      saveDraft(async ({ source, draft: edit, bytes, info }) => {
        // A name no other Library sample has, so the copy can be told apart in the list.
        const taken = (await library.list()).map((item) => `${item.name}.wav`)
        const fileName = cardFileName(editedName(sample.name), '', taken)
        return library.add({
          name: stemOf(fileName),
          fileName,
          original: source.bytes,
          originalInfo: source.info,
          md7: bytes,
          md7Info: info,
          tags: [...sample.tags],
          music: editedMusic(sample.music),
          derivedFrom: { name: source.name, edits: [...edit.edits] },
        })
      }),
    [library, sample.name, sample.tags, sample.music, saveDraft],
  )

  const actions = useMemo<LibrarySampleEditActions>(
    () => ({ apply, undo, redo, discard, save }),
    [apply, discard, redo, save, undo],
  )
  return { state, actions }
}
