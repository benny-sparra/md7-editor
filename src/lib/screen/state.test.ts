import { describe, expect, it } from 'vitest'

import { MODES } from './guide'
import { deviceModeFor, guidePageFor, helpPageFor, parseScreenState } from './state'

describe('parseScreenState', () => {
  it('names the mode and page, and splits the text into lines', () => {
    expect(parseScreenState({ mode: 7, page: 4, row: 2, text: 'SETTINGS\nBrightness\n' })).toEqual({
      mode: 'settings',
      page: 'settings',
      row: 2,
      lines: ['SETTINGS', 'Brightness'],
    })
  })

  it('has no row for 7F, and keeps numbers it doesn’t know', () => {
    expect(parseScreenState({ mode: 9, page: 40, row: 0x7f, text: '' })).toEqual({
      mode: 9,
      page: 40,
      row: null,
      lines: [],
    })
  })

  it('drops control characters, broken UTF-8 and blank lines', () => {
    const state = parseScreenState({
      mode: 0,
      page: 1,
      row: 0x7f,
      text: ' FREE\u0007 PLAY \n\n\u0000\nDemo� Patch\r\n\u001b[2J',
    })
    expect(state.lines).toEqual(['FREE PLAY', 'Demo Patch', '[2J'])
  })

  it('cuts text longer than the firmware sends', () => {
    const state = parseScreenState({ mode: 0, page: 1, row: 0x7f, text: 'x\n'.repeat(1000) })
    expect(state.lines.length).toBeLessThanOrEqual(64)
    expect(state.lines.join('').length).toBeLessThanOrEqual(424)
  })
})

describe('guidePageFor', () => {
  const at = (mode: number, page: number) =>
    guidePageFor(parseScreenState({ mode, page, row: 0x7f, text: '' }))

  it('follows the MD-7’s mode', () => {
    expect(at(0, 1)).toBe('free-play')
    expect(at(2, 6)).toBe('drum-looper')
    expect(at(3, 11)).toBe('beat-sampler')
    expect(at(4, 7)).toBe('sequencer')
    expect(at(5, 8)).toBe('turntable')
    expect(at(6, 10)).toBe('midi')
    expect(at(7, 4)).toBe('settings')
    // The settings page from any mode.
    expect(at(0, 4)).toBe('settings')
  })

  it('names the mode to ask the MD-7 for', () => {
    expect(MODES.map(deviceModeFor)).toEqual([0, 2, 3, 4, 5, 6, 7])
  })

  it('has help only for the pages the notes are about', () => {
    const help = (mode: number, page: number) =>
      helpPageFor(parseScreenState({ mode, page, row: 0x7f, text: '' }))
    expect(help(0, 1)).toBe('free-play')
    expect(help(5, 8)).toBe('turntable')
    expect(help(7, 4)).toBe('settings')
    // The sound browser, the Turntable's files, Chord, diagnostics and a page it doesn't know.
    for (const [mode, page] of [
      [0, 5],
      [5, 9],
      [1, 1],
      [7, 15],
      [0, 99],
    ] as const) {
      expect(help(mode, page)).toBeNull()
    }
  })

  it('stays put where no guide page fits', () => {
    expect(at(1, 1)).toBeNull()
    expect(at(0, 17)).toBeNull()
    expect(at(0, 0)).toBeNull()
    expect(at(12, 1)).toBeNull()
  })
})
