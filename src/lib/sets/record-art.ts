/**
 * A Set drawn as a record, its cover on Home: a groove for each of its samples, as loud around the
 * record as the sample is through its length. Which samples, and the grooves' paths; no DOM.
 */
import { KIT_EMPTY } from '@/lib/card/types'
import { ownValue } from '@/lib/own-value'
import type { Peaks } from '@/lib/wav/peaks'
import type { SetRecord } from './types'

/** The most grooves a cover has: any more are too fine to tell apart at its size. */
export const RECORD_GROOVES = 16
/** Points around a groove. */
export const RECORD_POINTS = 120

/** The record's edge and its label's, in a view box from -50 to 50. */
export const RECORD_RADIUS = 49
export const LABEL_RADIUS = 15
const OUTER = 47
const INNER = 17

/**
 * The Library samples a Set's record is cut from, in slot order: all of them, or for a fuller Set
 * those on pads and an even spread of the rest. Null where the Set has none for a slot's file.
 */
export function recordSamples({
  info,
  files,
}: Pick<SetRecord, 'info' | 'files'>): (string | null)[] {
  const pads = new Set(info.kit.filter((slot) => slot !== KIT_EMPTY))
  const slots = [...info.slots].sort((a, b) => a.slot - b.slot)
  const rest = slots.filter(({ slot }) => !pads.has(slot))
  const room = Math.max(0, RECORD_GROOVES - (slots.length - rest.length))
  const spread = new Set(
    rest.length <= room
      ? rest
      : Array.from({ length: room }, (_, index) => rest[Math.floor((index * rest.length) / room)]),
  )
  return slots
    .filter((record) => pads.has(record.slot) || spread.has(record))
    .slice(0, RECORD_GROOVES)
    .map(({ file }) => ownValue(files, file.toLowerCase()) ?? null)
}

/** How loud a sample is through its length, from 0 to 1 at its loudest point. */
export function recordLevels({ min, max }: Peaks): number[] {
  const levels = Array.from(min, (low, index) => Math.max(Math.abs(low), Math.abs(max[index])))
  const loudest = levels.reduce((most, level) => Math.max(most, level), 0)
  if (!Number.isFinite(loudest) || loudest === 0) return levels.map(() => 0)
  return levels.map((level) => level / loudest)
}

/**
 * The path of groove `index` of `count`, counted in from the edge, filled between its two sides. No
 * levels gives a fine even line. Each starts further round than the last, so the attacks don't line up.
 */
export function groovePath(levels: readonly number[] | null, index: number, count: number): string {
  const band = (OUTER - INNER) / count
  const middle = OUTER - band * (index + 0.5)
  const turn = index * 2.4
  const side = (direction: 1 | -1) =>
    Array.from({ length: RECORD_POINTS }, (_, point) => {
      const swing = Math.min((levels?.[point] ?? 0) * band * 0.45 + 0.12, band / 2)
      const radius = middle + direction * swing
      const angle = turn + (point / RECORD_POINTS) * Math.PI * 2
      return `${(Math.cos(angle) * radius).toFixed(2)} ${(Math.sin(angle) * radius).toFixed(2)}`
    }).join('L')
  return `M${side(1)}ZM${side(-1)}Z`
}
