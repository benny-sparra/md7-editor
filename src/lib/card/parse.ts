/**
 * Reads `load_info.json` the way the firmware does (`load_info_restore`, ref 06 §6), and reports
 * every place where it had to be lenient as an `Issue`.
 */
import {
  KIT_EMPTY,
  KIT_KEYS,
  LIMITS,
  MANIFEST_PATH,
  SLOT_MAX,
  SLOT_MIN,
  type Issue,
  type LoadInfo,
  type SlotPitch,
  type SlotRecord,
} from '@/lib/card/types'

const encoder = new TextEncoder()

/** UTF-8 length, which is what the firmware's byte buffers measure. */
export function utf8Length(text: string): number {
  return encoder.encode(text).length
}

export function emptyLoadInfo(): LoadInfo {
  return {
    version: 3,
    trim_unit: 'frames',
    kit: Array.from({ length: KIT_KEYS }, () => KIT_EMPTY),
    slots: [],
  }
}

export function isSlotNumber(value: number): boolean {
  return Number.isInteger(value) && value >= SLOT_MIN && value <= SLOT_MAX
}

type Json = Record<string, unknown>

const isObject = (value: unknown): value is Json =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

const isNumber = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value)

/** cJSON's `valueint`: the double truncated towards zero. */
const toInt = (value: number) => Math.trunc(value)

/** Cuts `text` to at most `maxBytes` UTF-8 bytes without splitting a character. */
function truncateUtf8(text: string, maxBytes: number): string {
  let out = ''
  let bytes = 0
  for (const char of text) {
    const size = utf8Length(char)
    if (bytes + size > maxBytes) break
    out += char
    bytes += size
  }
  return out
}

function parseKit(root: Json, issues: Issue[]): number[] {
  const raw = root.kit
  if (!Array.isArray(raw)) {
    issues.push({
      code: 'manifest.field-defaulted',
      severity: 'info',
      path: MANIFEST_PATH,
      data: { fields: 'kit' },
    })
    return emptyLoadInfo().kit
  }

  const kit: number[] = []
  raw.forEach((value: unknown, index) => {
    if (!isNumber(value)) {
      // Skipped without using up a key position.
      issues.push({
        code: 'kit.invalid-entry',
        severity: 'warning',
        path: MANIFEST_PATH,
        data: { index, value: JSON.stringify(value) ?? String(value) },
      })
      return
    }
    const slot = toInt(value)
    if (slot !== KIT_EMPTY && !isSlotNumber(slot)) {
      issues.push({
        code: 'kit.invalid-entry',
        severity: 'warning',
        path: MANIFEST_PATH,
        data: { index, value: slot },
      })
      kit.push(KIT_EMPTY)
      return
    }
    kit.push(slot)
  })

  if (kit.length !== KIT_KEYS) {
    issues.push({
      code: 'kit.wrong-length',
      severity: 'warning',
      path: MANIFEST_PATH,
      data: { expected: KIT_KEYS, actual: kit.length },
    })
  }
  while (kit.length < KIT_KEYS) kit.push(KIT_EMPTY)
  return kit.slice(0, KIT_KEYS)
}

const NUMBER_FIELDS = [
  'start',
  'end',
  'sample_rate_hz',
  'channels',
  'frames',
  'duration_ms',
] as const

function parsePitch(raw: unknown, slot: number, defaulted: string[], issues: Issue[]): SlotPitch {
  const pitch: SlotPitch = { mode: 'original', base_note: 60, fine_cents: 0 }
  if (!isObject(raw)) {
    defaulted.push('pitch')
    return pitch
  }
  if (raw.mode === undefined) defaulted.push('pitch.mode')
  else if (raw.mode === 'key-track') pitch.mode = 'key-track'
  else if (raw.mode !== 'original') {
    issues.push({
      code: 'slot.pitch-mode-unknown',
      severity: 'warning',
      slot,
      data: { value: typeof raw.mode === 'string' ? raw.mode : JSON.stringify(raw.mode) },
    })
  }
  for (const field of ['base_note', 'fine_cents'] as const) {
    const value = raw[field]
    if (isNumber(value)) pitch[field] = toInt(value)
    else defaulted.push(`pitch.${field}`)
  }
  return pitch
}

function parseSlot(raw: unknown, index: number, issues: Issue[]): SlotRecord | undefined {
  if (!isObject(raw) || !isNumber(raw.slot) || typeof raw.file !== 'string') {
    issues.push({
      code: 'slot.invalid-record',
      severity: 'error',
      path: MANIFEST_PATH,
      data: { index },
    })
    return undefined
  }

  const slot = toInt(raw.slot)
  if (!isSlotNumber(slot)) {
    issues.push({
      code: 'slot.out-of-range',
      severity: 'error',
      path: MANIFEST_PATH,
      slot,
      data: { index, min: SLOT_MIN, max: SLOT_MAX },
    })
    return undefined
  }

  let file = raw.file
  const fileBytes = utf8Length(file)
  if (fileBytes > LIMITS.fileFieldMaxChars) {
    file = truncateUtf8(file, LIMITS.fileFieldMaxChars)
    issues.push({
      code: 'slot.file-truncated',
      severity: 'error',
      slot,
      path: file,
      data: { limit: LIMITS.fileFieldMaxChars, actual: fileBytes },
    })
  }

  const defaulted: string[] = []
  const numbers = {} as Record<(typeof NUMBER_FIELDS)[number], number>
  for (const field of NUMBER_FIELDS) {
    const value = raw[field]
    if (isNumber(value)) numbers[field] = toInt(value)
    else {
      numbers[field] = 0
      defaulted.push(field)
    }
  }
  const pitch = parsePitch(raw.pitch, slot, defaulted, issues)

  if (defaulted.length > 0) {
    issues.push({
      code: 'manifest.field-defaulted',
      severity: 'info',
      slot,
      data: { fields: defaulted.join(',') },
    })
  }

  return {
    slot,
    file,
    start: numbers.start,
    end: numbers.end,
    sample_rate_hz: numbers.sample_rate_hz,
    channels: numbers.channels,
    frames: numbers.frames,
    duration_ms: numbers.duration_ms,
    pitch,
  }
}

function parseSlots(root: Json, issues: Issue[]): SlotRecord[] {
  if (!Array.isArray(root.slots)) {
    issues.push({
      code: 'manifest.field-defaulted',
      severity: 'info',
      path: MANIFEST_PATH,
      data: { fields: 'slots' },
    })
    return []
  }

  const bySlot = new Map<number, SlotRecord>()
  root.slots.forEach((raw: unknown, index) => {
    const record = parseSlot(raw, index, issues)
    if (!record) return
    if (bySlot.has(record.slot)) {
      // The last one wins.
      issues.push({
        code: 'slot.duplicate',
        severity: 'warning',
        slot: record.slot,
        data: { index },
      })
    }
    bySlot.set(record.slot, record)
  })
  return [...bySlot.values()].sort((a, b) => a.slot - b.slot)
}

export function parseLoadInfo(text: string): { info: LoadInfo; issues: Issue[] } {
  const bytes = utf8Length(text)
  if (bytes > LIMITS.manifestMaxBytes) {
    return {
      info: emptyLoadInfo(),
      issues: [
        {
          code: 'manifest.too-large',
          severity: 'error',
          path: MANIFEST_PATH,
          data: { limit: LIMITS.manifestMaxBytes, actual: bytes },
        },
      ],
    }
  }

  let root: unknown
  try {
    root = JSON.parse(text)
  } catch {
    root = undefined
  }
  if (!isObject(root)) {
    return {
      info: emptyLoadInfo(),
      issues: [{ code: 'manifest.invalid-json', severity: 'error', path: MANIFEST_PATH }],
    }
  }

  const issues: Issue[] = []
  const kit = parseKit(root, issues)
  const slots = parseSlots(root, issues)
  return { info: { version: 3, trim_unit: 'frames', kit, slots }, issues }
}
