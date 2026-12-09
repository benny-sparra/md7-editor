/**
 * The monitor's log as a JSON capture, so real MD-7 streams can replace the synthetic fixtures in
 * `fixtures.ts` (docs/plan/hardware-pass.md §3, S3).
 */
import type { MidiEvent } from '@/lib/midi/parse'

export const CAPTURE_FORMAT = 'md7-midi-capture'
const CAPTURE_VERSION = 1

/**
 * Prints `events`, oldest first, as a capture: one message per line, each
 * `[milliseconds since the first message, ...bytes]`, rounded to a tenth of a millisecond.
 */
export function captureJson(events: readonly MidiEvent[], input: string, savedAt: Date): string {
  const start = events[0]?.timestamp ?? 0
  const lines = events.map(({ timestamp, bytes }) =>
    JSON.stringify([Math.round((timestamp - start) * 10) / 10, ...bytes]),
  )
  const header = [
    `  "format": ${JSON.stringify(CAPTURE_FORMAT)}`,
    `  "version": ${CAPTURE_VERSION}`,
    `  "input": ${JSON.stringify(input)}`,
    `  "savedAt": ${JSON.stringify(savedAt.toISOString())}`,
  ]
  const messages = lines.length === 0 ? '[]' : `[\n    ${lines.join(',\n    ')}\n  ]`
  return `{\n${header.join(',\n')},\n  "messages": ${messages}\n}\n`
}

/** `20261205-231500` for a saved file's name, in local time. */
export function fileStamp(savedAt: Date): string {
  const two = (value: number) => String(value).padStart(2, '0')
  const date = `${savedAt.getFullYear()}${two(savedAt.getMonth() + 1)}${two(savedAt.getDate())}`
  const time = `${two(savedAt.getHours())}${two(savedAt.getMinutes())}${two(savedAt.getSeconds())}`
  return `${date}-${time}`
}

/** `md7-midi-20261205-231500.json`, in local time. */
export function captureFileName(savedAt: Date): string {
  return `md7-midi-${fileStamp(savedAt)}.json`
}
