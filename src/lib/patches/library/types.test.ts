import { describe, expect, it } from 'vitest'
import { LIBRARY_FIT_CODES, libraryVoiceId, parseLibraryVoiceId } from './types'

describe('library voice ids', () => {
  it('round-trips a bank and slot', () => {
    expect(libraryVoiceId('amy-01', 0)).toBe('amy-01:0')
    expect(parseLibraryVoiceId(libraryVoiceId('amy-01', 0))).toEqual({ bank: 'amy-01', slot: 0 })
    expect(parseLibraryVoiceId('aquanode-pads:31')).toEqual({ bank: 'aquanode-pads', slot: 31 })
  })

  it.each([
    '',
    ':3',
    'amy-01',
    'amy-01:',
    'amy-01:32',
    'amy-01:-1',
    'amy-01:01',
    'amy-01:1.5',
    'amy-01:1e1',
    'amy-01: 3',
    'a:b:3',
    'amy/01:3',
    '../amy:3',
  ])('refuses %j', (id) => {
    expect(parseLibraryVoiceId(id)).toBeUndefined()
  })

  it('lists each fit code once', () => {
    expect(new Set(LIBRARY_FIT_CODES).size).toBe(LIBRARY_FIT_CODES.length)
  })
})
