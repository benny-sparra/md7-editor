import { describe, expect, it } from 'vitest'

import { CAPTURE_FORMAT, captureFileName, captureJson } from '@/lib/midi/capture'
import { MidiParser } from '@/lib/midi/parse'

const savedAt = new Date(2026, 11, 5, 23, 15, 7)

describe('captureJson', () => {
  it('writes each message as its time since the first one and its bytes', () => {
    const parser = new MidiParser()
    const events = [
      ...parser.push([0x90, 60, 100], 1000.04),
      ...parser.push([0xb0, 1, 100], 1000.56),
      ...parser.push([0x80, 60, 0], 1250),
    ]
    const json = captureJson(events, 'MD-7 MIDI + HID', savedAt)
    expect(JSON.parse(json)).toEqual({
      format: CAPTURE_FORMAT,
      version: 1,
      input: 'MD-7 MIDI + HID',
      savedAt: savedAt.toISOString(),
      messages: [
        [0, 0x90, 60, 100],
        [0.5, 0xb0, 1, 100],
        [250, 0x80, 60, 0],
      ],
    })
    expect(json).toContain('\n    [0.5,176,1,100],\n')
  })

  it('writes an empty capture and escapes the input name', () => {
    const parsed = JSON.parse(captureJson([], 'A "quoted" port', savedAt))
    expect(parsed.messages).toEqual([])
    expect(parsed.input).toBe('A "quoted" port')
  })
})

describe('captureFileName', () => {
  it('names the file after the local time it was saved', () => {
    expect(captureFileName(savedAt)).toBe('md7-midi-20261205-231507.json')
  })
})
