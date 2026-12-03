/**
 * A draft of destructive edits to one slot's audio (docs/plan/sample-editing.md §4–5): the source
 * audio, the list of edits with undo and redo, the rendered result, and saving it as a new file.
 *
 * When the slot's file is an edit saved earlier, the draft starts from that edit's own source with
 * its edits already in the list, so undo can go back past the save without any loss.
 */
import { useCallback, useEffect, useMemo, useState } from 'react'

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
import { sha256Hex } from '@/lib/workspace/samples-shared'
import type { CardController } from './use-card'
import type { SlotsActions } from './use-slots'

type SampleEditErrorCode = DeviceErrorCode | EditIssueCode

interface Source {
  /** The unedited audio's file, kept in the Library with the edit. */
  bytes: Uint8Array
  info: WavInfo
  channels: Float32Array[]
  /** What the source is called, for "Made from …". */
  name: string
  /** The edits already in the slot's file. */
  saved: EditOp[]
  /** The slot's file on the card. */
  path: string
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
  /** How many of `edits` the slot's file already has. */
  savedCount: number
  canUndo: boolean
  canRedo: boolean
  /** The edit `redo` would put back. */
  nextRedo: EditOp | null
  /** The edits differ from the slot's file. */
  dirty: boolean
  /** The current result. Empty until loaded. */
  render: readonly Float32Array[]
  frames: number
  /** The result goes past full scale and will clip when saved. */
  clips: boolean
  saving: boolean
  error: SampleEditErrorCode | null
}

interface SampleEditSaveResult {
  path: string
  /** Slots whose trim no longer held any audio, so it went back to the whole file. */
  trimReset: SlotNumber[]
}

export interface SampleEditActions {
  /** Adds an edit. Returns why it can't be applied, or null when it was. */
  apply: (op: EditOp) => EditIssueCode | null
  undo: () => void
  redo: () => void
  /** Goes back to the slot's file as it is. */
  discard: () => void
  /**
   * Saves the result as a new file next to the old one, adds it to the Library and points `slots`
   * at it (the edited slot first), each keeping its pitch with its trim mapped. Resolves null when
   * it failed; the error says why, or the card's error for a failed write.
   */
  save: (slots: readonly SlotNumber[]) => Promise<SampleEditSaveResult | null>
}

const same = (a: readonly EditOp[], b: readonly EditOp[]) => JSON.stringify(a) === JSON.stringify(b)

const stemOf = (path: string) => baseName(path).replace(/\.[^.]*$/, '')

function decode(bytes: Uint8Array) {
  const header = readWavInfo(bytes, bytes.length)
  if (header.status !== 'ok') return null
  const channels = decodePcm16(bytes, header.info)
  return channels && channels[0].length > 0 ? { info: header.info, channels } : null
}

export function useSampleEdit(
  card: CardController,
  record: SlotRecord,
  slotActions: SlotsActions,
): { state: SampleEditState; actions: SampleEditActions } {
  const device = useDevice()
  const { store, entries } = card.state
  const { writeFile } = card.actions
  const [status, setStatus] = useState<SampleEditState['status']>('loading')
  const [source, setSource] = useState<Source | null>(null)
  const [draft, setDraft] = useState<Draft | null>(null)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<SampleEditErrorCode | null>(null)
  const path = entries.find((entry) => entry.path.toLowerCase() === record.file.toLowerCase())?.path

  useEffect(() => {
    let live = true
    setStatus('loading')
    setSource(null)
    setDraft(null)
    setError(null)
    if (!store || !path) {
      setStatus('failed')
      return
    }
    void (async () => {
      let bytes: Uint8Array
      try {
        bytes = await store.read(path)
      } catch (failure) {
        if (!live) return
        setError(toDeviceErrorCode(failure))
        setStatus('failed')
        return
      }
      const current = decode(bytes)
      if (!current) {
        if (live) setStatus('unsupported')
        return
      }
      let next: Source = { bytes, ...current, name: stemOf(path), saved: [], path }
      // An edit saved earlier is in the Library under the hash of its bytes, with its source.
      const sample = await device.library.get(await sha256Hex(bytes)).catch(() => undefined)
      if (sample?.derivedFrom) {
        const original = await device.library.readOriginal(sample.id).catch(() => undefined)
        const parent = original && decode(original)
        const edits = sample.derivedFrom.edits
        if (parent) {
          try {
            // Only trust the recipe if it still gives audio the length of the card's file.
            if (renderEdits(parent.channels, edits)[0].length === current.info.frames) {
              next = {
                bytes: original,
                ...parent,
                name: sample.derivedFrom.name,
                saved: edits,
                path,
              }
            }
          } catch {
            // A recipe that no longer applies: edit the card's file as it is.
          }
        }
      } else if (sample) {
        next = { ...next, name: sample.name }
      }
      if (!live) return
      setSource(next)
      setDraft({ edits: [...next.saved], redo: [], render: current.channels })
      setStatus('ready')
    })()
    return () => {
      live = false
    }
  }, [device, store, path])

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
    async (slots: readonly SlotNumber[]) => {
      if (!source || !draft || saving) return null
      setSaving(true)
      setError(null)
      try {
        const bytes = encodeMd7Wav(draft.render, source.info.sampleRate, {
          dither: needsDither(draft.edits),
        })
        const header = readWavInfo(bytes, bytes.length)
        if (header.status !== 'ok') throw new Error('The encoder wrote an unreadable WAV')

        const folder = parentPath(source.path)
        const taken = entries
          .filter((entry) => parentPath(entry.path) === folder)
          .map((entry) => baseName(entry.path))
        const newPath = cardFileName(editedName(source.name), folder, taken)

        try {
          await device.library.add({
            name: stemOf(newPath),
            fileName: baseName(newPath),
            original: source.bytes,
            originalInfo: source.info,
            md7: bytes,
            md7Info: header.info,
            derivedFrom: { name: source.name, edits: [...draft.edits] },
          })
        } catch (failure) {
          setError(toDeviceErrorCode(failure))
          return null
        }
        const written = await writeFile(newPath, bytes)
        // A failed write is reported in the card's error.
        if (!written) return null

        // The slot's trim is in the frames of its file, which has the saved edits. If undo went
        // back past those, there's no way to carry it over.
        const keepsSaved = same(draft.edits.slice(0, source.saved.length), source.saved)
        const added = draft.edits.slice(source.saved.length)
        const trimReset: SlotNumber[] = []
        for (const slot of slots) {
          const target = card.state.info.slots.find((item) => item.slot === slot)
          if (!target) continue
          const trim: FrameRange = { start: target.start, end: target.end }
          const whole = trim.start === 0 && trim.end === 0
          const mapped = keepsSaved
            ? mapTrimThrough(target.frames, added, trim)
            : { trim: { start: 0, end: 0 }, reset: !whole }
          if (mapped.reset) trimReset.push(slot)
          slotActions.swapAudio(slot, newPath, written, mapped.trim)
        }
        return { path: newPath, trimReset }
      } finally {
        setSaving(false)
      }
    },
    [card.state.info.slots, device, draft, entries, saving, slotActions, source, writeFile],
  )

  const state = useMemo<SampleEditState>(() => {
    const render = draft?.render ?? []
    return {
      status,
      sourceName: source?.name ?? null,
      sampleRate: source?.info.sampleRate ?? record.sample_rate_hz,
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
  }, [draft, error, record.sample_rate_hz, saving, source, status])

  const actions = useMemo<SampleEditActions>(
    () => ({ apply, undo, redo, discard, save }),
    [apply, discard, redo, save, undo],
  )
  return { state, actions }
}
