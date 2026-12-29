import { describe, expect, it } from 'vitest'

import { byteStreamFixtures, flatten } from '@/lib/midi/fixtures'
import { MidiParser, type MidiEvent } from '@/lib/midi/parse'

const parseAll = (bytes: number[]) => new MidiParser().push(bytes, 7)

const strip = (events: MidiEvent[]) =>
  events.map(({ bytes: _bytes, timestamp: _t, ...rest }) => rest)

describe('MidiParser', () => {
  it('parses note on, its CC1 mirror, note off and its mirror', () => {
    const events = parseAll([0x90, 60, 100, 0xb0, 1, 100, 0x80, 60, 0, 0xb0, 1, 0])
    expect(strip(events)).toEqual([
      { type: 'note-on', channel: 1, note: 60, velocity: 100 },
      { type: 'cc', channel: 1, controller: 1, value: 100, mirrorOf: 60 },
      { type: 'note-off', channel: 1, note: 60, velocity: 0 },
      { type: 'cc', channel: 1, controller: 1, value: 0, mirrorOf: 60 },
    ])
    expect(events[0]).toMatchObject({ bytes: [0x90, 60, 100], timestamp: 7 })
  })

  it('treats note on with velocity 0 as note off', () => {
    expect(strip(parseAll([0x95, 61, 0]))).toEqual([
      { type: 'note-off', channel: 6, note: 61, velocity: 0 },
    ])
  })

  it('handles running status', () => {
    const events = parseAll([0x90, 60, 100, 64, 90, 60, 0])
    expect(strip(events)).toEqual([
      { type: 'note-on', channel: 1, note: 60, velocity: 100 },
      { type: 'note-on', channel: 1, note: 64, velocity: 90 },
      { type: 'note-off', channel: 1, note: 60, velocity: 0 },
    ])
    expect(events[1].bytes).toEqual([0x90, 64, 90])
  })

  it('assembles messages split across chunks', () => {
    const parser = new MidiParser()
    expect(parser.push([0x90, 60])).toEqual([])
    expect(strip(parser.push([100, 0xb0]))).toEqual([
      { type: 'note-on', channel: 1, note: 60, velocity: 100 },
    ])
    expect(strip(parser.push([1, 100]))).toEqual([
      { type: 'cc', channel: 1, controller: 1, value: 100, mirrorOf: 60 },
    ])
  })

  it('only pairs a CC1 that directly follows with the matching channel and value', () => {
    const events = parseAll(
      [
        [0x90, 60, 100, 0xb0, 1, 99], // wrong value
        [0x90, 61, 100, 0xb1, 1, 100], // wrong channel
        [0x90, 62, 100, 0xb0, 7, 100, 0xb0, 1, 100], // not directly after
        [0xb0, 1, 100], // nothing pending
      ].flat(),
    )
    const ccs = events.filter((event) => event.type === 'cc')
    expect(ccs).toHaveLength(5)
    for (const cc of ccs) expect(cc.mirrorOf).toBeUndefined()
  })

  it('lets real-time bytes through without breaking a message or its mirror', () => {
    const events = parseAll([0x90, 0xf8, 60, 100, 0xfe, 0xb0, 1, 100])
    expect(strip(events)).toEqual([
      { type: 'other' },
      { type: 'note-on', channel: 1, note: 60, velocity: 100 },
      { type: 'other' },
      { type: 'cc', channel: 1, controller: 1, value: 100, mirrorOf: 60 },
    ])
    expect(events[0].bytes).toEqual([0xf8])
  })

  it('reports other channel and system messages as other', () => {
    const events = parseAll([0xc0, 5, 0xe0, 0, 64, 0xf2, 1, 2, 0xf6, 0xf0, 0x7e, 1, 0xf7])
    expect(events.map((event) => [event.type, event.bytes])).toEqual([
      ['other', [0xc0, 5]],
      ['other', [0xe0, 0, 64]],
      ['other', [0xf2, 1, 2]],
      ['other', [0xf6]],
      ['other', [0xf0, 0x7e, 1, 0xf7]],
    ])
  })

  it('clears running status after a system common message and drops orphan data', () => {
    expect(parseAll([0x90, 60, 100, 0xf6, 61, 100])).toHaveLength(2)
    expect(parseAll([60, 100])).toEqual([])
  })

  it('drops an unterminated SysEx when a status byte arrives', () => {
    expect(strip(parseAll([0xf0, 1, 2, 0x90, 60, 1]))).toEqual([
      { type: 'note-on', channel: 1, note: 60, velocity: 1 },
    ])
  })

  it('forgets partial messages and running status on reset', () => {
    const parser = new MidiParser()
    parser.push([0x90, 60])
    parser.reset()
    expect(parser.push([100, 0x80, 60, 0])).toHaveLength(1)
  })

  it('drops a SysEx that never ends, then carries on', () => {
    const parser = new MidiParser()
    parser.push([0xf0])
    const chunk = new Uint8Array(64 * 1024).fill(0x01)
    for (let i = 0; i < 17; i++) expect(parser.push(chunk)).toEqual([])
    // Its late end is a stray byte, not a message holding all of the above.
    expect(parser.push([0xf7]).every((event) => event.bytes.length === 1)).toBe(true)
    expect(strip(parser.push([0x90, 60, 100]))).toEqual([
      { type: 'note-on', channel: 1, note: 60, velocity: 100 },
    ])
  })

  describe.each(byteStreamFixtures)('fixture: $name', (fixture) => {
    it('parses the same whether delivered per message or as one stream', () => {
      const perMessage = new MidiParser()
      const split = fixture.messages.flatMap((message) => perMessage.push(message))
      expect(new MidiParser().push(flatten(fixture.messages))).toEqual(split)
      expect(split).toHaveLength(fixture.messages.length)
    })

    it('pairs every velocity mirror with the note before it', () => {
      const events = new MidiParser().push(flatten(fixture.messages))
      const pairs = events.flatMap((event, index) => {
        if (event.type !== 'cc' || event.controller !== 105) return []
        const before = events[index - 1]
        const note = before.type === 'note-on' || before.type === 'note-off' ? before.note : null
        return [{ before: before.type, note, mirrorOf: event.mirrorOf }]
      })
      expect(pairs.length).toBeGreaterThan(0)
      for (const pair of pairs) {
        expect(['note-on', 'note-off']).toContain(pair.before)
        expect(pair.mirrorOf).toBe(pair.note)
      }
    })
  })
})
