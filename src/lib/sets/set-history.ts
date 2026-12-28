/**
 * Undo and redo for a Set's edits. Each step keeps the manifest and the Library sample behind each
 * file from before and after it, since saving drops the bindings a manifest no longer uses. The
 * history is a value: `useSet` holds it, in memory only.
 */
import { serialiseLoadInfo } from '@/lib/card/serialise'
import { KIT_EMPTY, KIT_KEYS, type LoadInfo, type SlotNumber } from '@/lib/card/types'
import { ownValue } from '@/lib/own-value'
import { manifestPaths } from '@/lib/sets/plan-apply'

/** How many steps can be undone. */
export const HISTORY_LIMIT = 50
/** Edits from one control closer together than this are one step. */
const CONTROL_PAUSE_MS = 1_000

export interface SetContent {
  info: LoadInfo
  /** Library sample id by lower-cased card path. */
  files: Readonly<Record<string, string>>
}

/** What a step did, for the UI to put into words. */
export type SetChange = {
  /** The kit keys (0 = C4) that sound different for it. */
  pads: readonly number[]
} & (
  | { kind: 'pad'; key: number; slot: SlotNumber; file: string | null }
  | { kind: 'pad-cleared'; key: number }
  | { kind: 'pads'; count: number }
  /** A sample put in a slot, in place of any there before. */
  | { kind: 'slot'; slot: SlotNumber; file: string }
  | { kind: 'slot-cleared'; slot: SlotNumber; file: string }
  | { kind: 'trim' | 'tune'; slot: SlotNumber }
  | { kind: 'slots'; count: number }
  /** Samples put in slots, and on the pads too for `pad-samples`. */
  | { kind: 'slot-samples' | 'pad-samples'; count: number }
  | { kind: 'mixed' }
)

/** Which control an edit came from, so that one drag, or a run of key presses, is one step. */
export interface ControlUse {
  control: string
  /** Identifies the press for an edit made while dragging. */
  press?: number | undefined
}

interface Origin extends Partial<ControlUse> {
  /** Shared by the edits of one action. */
  group?: number | undefined
  /** When it was made, in milliseconds. */
  at: number
}

interface Step extends Origin {
  before: SetContent
  after: SetContent
  change: SetChange
}

export interface SetHistory {
  /** Oldest first. */
  past: readonly Step[]
  /** The next to redo is last. */
  future: readonly Step[]
}

export const EMPTY_HISTORY: SetHistory = { past: [], future: [] }

/** Equal for Sets that would be saved the same. */
export const contentKey = ({ info, files }: SetContent) =>
  JSON.stringify([
    serialiseLoadInfo(info),
    Object.entries(files).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)),
  ])

/** `files` without paths the manifest no longer uses. */
export function usedFiles({ info, files }: SetContent): Record<string, string> {
  const used = new Map<string, string>()
  for (const path of manifestPaths(info)) {
    const key = path.toLowerCase()
    const id = ownValue(files, key)
    if (id !== undefined) used.set(key, id)
  }
  return Object.fromEntries(used)
}

/** Says what changed between two states of a Set. Recalculated durations don't count. */
export function describeChange(before: SetContent, after: SetContent): SetChange {
  const old = new Map(before.info.slots.map((record) => [record.slot, record]))
  const now = new Map(after.info.slots.map((record) => [record.slot, record]))
  const bound = ({ files }: SetContent, file: string) => ownValue(files, file.toLowerCase())
  const slots = [...new Set([...old.keys(), ...now.keys()])].flatMap((slot) => {
    const was = old.get(slot)
    const is = now.get(slot)
    if (!is) return [{ slot, kind: 'cleared' as const, file: was!.file }]
    if (!was || was.file !== is.file || bound(before, was.file) !== bound(after, is.file)) {
      return [{ slot, kind: 'filled' as const, file: is.file }]
    }
    const trimmed = was.start !== is.start || was.end !== is.end
    const tuned =
      was.pitch.base_note !== is.pitch.base_note || was.pitch.fine_cents !== is.pitch.fine_cents
    if (!trimmed && !tuned) return []
    const kind = trimmed && tuned ? ('other' as const) : trimmed ? ('trim' as const) : 'tune'
    return [{ slot, kind, file: is.file }]
  })
  const kit = ({ info }: SetContent, key: number) => info.kit[key] ?? KIT_EMPTY
  const all = Array.from({ length: KIT_KEYS }, (_, key) => key)
  const keys = all.filter((key) => kit(before, key) !== kit(after, key))
  const changed = new Set(slots.map(({ slot }) => slot))
  const pads = all.filter((key) => keys.includes(key) || changed.has(kit(after, key)))

  const [first] = slots
  const [key] = keys
  const allFilled = slots.every(({ kind }) => kind === 'filled')
  // The new samples and the changed pads are the same ones.
  const placed =
    allFilled &&
    keys.length === slots.length &&
    new Set(keys.map((each) => kit(after, each))).size === keys.length &&
    keys.every((each) => changed.has(kit(after, each)))

  if (key !== undefined && keys.length === 1 && (slots.length === 0 || placed)) {
    const slot = kit(after, key)
    return slot === KIT_EMPTY
      ? { kind: 'pad-cleared', key, pads }
      : { kind: 'pad', key, slot, file: now.get(slot)?.file ?? null, pads }
  }
  if (first === undefined) {
    return keys.length > 0 ? { kind: 'pads', count: keys.length, pads } : { kind: 'mixed', pads }
  }
  if (placed) return { kind: 'pad-samples', count: slots.length, pads }
  // Clearing a slot takes it off its pads as well.
  if (
    slots.length === 1 &&
    first.kind === 'cleared' &&
    keys.every((each) => kit(before, each) === first.slot && kit(after, each) === KIT_EMPTY)
  ) {
    return { kind: 'slot-cleared', slot: first.slot, file: first.file, pads }
  }
  if (keys.length > 0) return { kind: 'mixed', pads }
  if (slots.length === 1) {
    if (first.kind === 'filled') return { kind: 'slot', slot: first.slot, file: first.file, pads }
    if (first.kind === 'trim' || first.kind === 'tune') {
      return { kind: first.kind, slot: first.slot, pads }
    }
  }
  return { kind: allFilled ? 'slot-samples' : 'slots', count: slots.length, pads }
}

/** Whether an edit carries on the step before it. */
function joins(last: Step, next: Origin): boolean {
  if (next.group !== undefined || last.group !== undefined) return last.group === next.group
  if (next.control === undefined || last.control !== next.control) return false
  if (next.press !== undefined || last.press !== undefined) return last.press === next.press
  return next.at - last.at < CONTROL_PAUSE_MS
}

/** Adds an edit, joined to the last step when they belong together. One that changes nothing adds none. */
export function recordEdit(
  history: SetHistory,
  before: SetContent,
  after: SetContent,
  origin: Origin,
): SetHistory {
  const result = contentKey(after)
  if (contentKey(before) === result) return history
  const last = history.past.at(-1)
  const joined = last !== undefined && history.future.length === 0 && joins(last, origin)
  const from = joined ? last.before : before
  const past = joined ? history.past.slice(0, -1) : history.past
  // Dragged there and back again.
  if (contentKey(from) === result) return { past, future: [] }
  const step: Step = { ...origin, before: from, after, change: describeChange(from, after) }
  return { past: [...past, step].slice(-HISTORY_LIMIT), future: [] }
}

/** Takes the last step back, or null when there's none. */
export function undoStep({ past, future }: SetHistory) {
  const step = past.at(-1)
  if (!step) return null
  const history: SetHistory = { past: past.slice(0, -1), future: [...future, step] }
  return { history, content: step.before, change: step.change }
}

/** Makes the last undone step again, or null when there's none. */
export function redoStep({ past, future }: SetHistory) {
  const step = future.at(-1)
  if (!step) return null
  const history: SetHistory = { past: [...past, step], future: future.slice(0, -1) }
  return { history, content: step.after, change: step.change }
}
