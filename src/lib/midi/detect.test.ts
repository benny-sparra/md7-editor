import { describe, expect, it } from 'vitest'

import { findMd7Inputs } from '@/lib/midi/detect'
import type { MidiInputInfo } from '@/lib/midi/midi-access'

const port = (
  id: string,
  name: string,
  state: MidiInputInfo['state'] = 'connected',
): MidiInputInfo => ({ id, name, manufacturer: '', state })

describe('findMd7Inputs', () => {
  it('finds MD-7 ports, USB before BLE, and ignores others', () => {
    const matches = findMd7Inputs([
      port('a', 'IAC Driver Bus 1'),
      port('b', 'MD-7 MIDI'),
      port('c', '2- MD-7 MIDI + HID'),
      port('d', 'MD7 keyboard'),
    ])
    expect(matches.map(({ input, transport }) => [input.id, transport])).toEqual([
      ['c', 'usb'],
      ['b', 'ble'],
    ])
  })

  it('ranks connected ports before disconnected ones and matches any case', () => {
    const matches = findMd7Inputs([
      port('usb', 'MD-7 MIDI + HID Port 1', 'disconnected'),
      port('ble', 'md-7 midi'),
    ])
    expect(matches.map((match) => match.input.id)).toEqual(['ble', 'usb'])
  })

  it('returns an empty list when nothing matches', () => {
    expect(findMd7Inputs([])).toEqual([])
  })
})
