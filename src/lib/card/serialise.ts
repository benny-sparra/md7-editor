/**
 * Writes `load_info.json` byte for byte the way the firmware's `cJSON_Print` does (ref 06 §6):
 * one tab per depth, `"key":<TAB>value`, arrays inline as `[a, b]`, no trailing newline. Keys are
 * written in the firmware's order.
 */
import type { LoadInfo, SlotRecord } from '@/lib/card/types'

/** An object as ordered members, so key order is explicit. */
class JsonObject {
  readonly members: [string, Value][]
  constructor(members: [string, Value][]) {
    this.members = members
  }
}

type Value = string | number | Value[] | JsonObject

function printString(value: string): string {
  let out = '"'
  for (const char of value) {
    const code = char.charCodeAt(0)
    if (char === '"') out += '\\"'
    else if (char === '\\') out += '\\\\'
    else if (char === '\b') out += '\\b'
    else if (char === '\f') out += '\\f'
    else if (char === '\n') out += '\\n'
    else if (char === '\r') out += '\\r'
    else if (char === '\t') out += '\\t'
    else if (code < 0x20) out += `\\u${code.toString(16).padStart(4, '0')}`
    else out += char
  }
  return `${out}"`
}

function print(value: Value, depth: number): string {
  // Every manifest number is an integer.
  if (typeof value === 'number') return Number.isFinite(value) ? String(Math.trunc(value)) : '0'
  if (typeof value === 'string') return printString(value)
  if (Array.isArray(value)) return `[${value.map((item) => print(item, depth + 1)).join(', ')}]`
  const inner = depth + 1
  const members = value.members.map(
    ([key, item]) => `${'\t'.repeat(inner)}${printString(key)}:\t${print(item, inner)}`,
  )
  const body = members.length ? `${members.join(',\n')}\n` : ''
  return `{\n${body}${'\t'.repeat(depth)}}`
}

function slotObject(record: SlotRecord): JsonObject {
  return new JsonObject([
    ['slot', record.slot],
    ['file', record.file],
    ['start', record.start],
    ['end', record.end],
    ['sample_rate_hz', record.sample_rate_hz],
    ['channels', record.channels],
    ['frames', record.frames],
    ['duration_ms', record.duration_ms],
    [
      'pitch',
      new JsonObject([
        ['mode', record.pitch.mode],
        ['base_note', record.pitch.base_note],
        ['fine_cents', record.pitch.fine_cents],
      ]),
    ],
  ])
}

/** `extra` adds string members after the firmware's own, which it ignores. */
export function serialiseLoadInfo(info: LoadInfo, extra: [string, string][] = []): string {
  const slots = [...info.slots].sort((a, b) => a.slot - b.slot).map(slotObject)
  return print(
    new JsonObject([
      ['version', 3],
      ['trim_unit', 'frames'],
      ['kit', [...info.kit]],
      ['slots', slots],
      ...extra,
    ]),
    0,
  )
}
