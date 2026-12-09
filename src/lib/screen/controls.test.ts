import { describe, expect, it } from 'vitest'

import { MODE_COMMANDS, auxCommand, fnCommand, keyCommand } from './controls'
import { checkCommand } from './link'
import type { ScreenPage } from './page'

const PAGES: ScreenPage[] = [
  'free-play',
  'drum-looper',
  'beat-sampler',
  'sequencer',
  'turntable',
  'midi',
  'settings',
  'mode-menu',
  'sound-browser',
  'unknown',
]

describe('control commands', () => {
  it('holds and releases kit keys by MIDI note', () => {
    expect(keyCommand(0, true)).toBe('kh60')
    expect(keyCommand(0, false)).toBe('kx60')
    expect(keyCommand(12, true)).toBe('kh72')
  })

  it.each([-1, 13, 1.5, Number.NaN])('refuses key %s', (key) => {
    expect(() => keyCommand(key, true)).toThrow('No such key')
  })

  it('holds and releases Fn', () => {
    expect(fnCommand(true)).toBe('nf0')
    expect(fnCommand(false)).toBe('nf1')
  })

  it('maps AUX buttons per page, with the gaps the console has', () => {
    expect([1, 2, 3].map((aux) => auxCommand('sequencer', aux as 1 | 2 | 3))).toEqual([
      'sa1',
      'sa2',
      'sa3',
    ])
    expect(auxCommand('free-play', 1)).toBeNull()
    expect(auxCommand('free-play', 2)).toBe('fxs')
    expect(auxCommand('sound-browser', 2)).toBe('fxx')
    // C♯ is Settings' own alias for AUX1.
    expect(auxCommand('settings', 1)).toBe('kn61')
    expect(auxCommand('mode-menu', 1)).toBeNull()
    expect(auxCommand('unknown', 3)).toBeNull()
  })

  it('builds only commands the console accepts', () => {
    const all = [
      ...Object.values(MODE_COMMANDS),
      ...PAGES.flatMap((page) => ([1, 2, 3] as const).map((aux) => auxCommand(page, aux))),
      ...Array.from({ length: 13 }, (_, key) => [keyCommand(key, true), keyCommand(key, false)]),
      fnCommand(true),
      fnCommand(false),
    ]
      .flat()
      .filter((command): command is string => command !== null)
    for (const command of all) expect(() => checkCommand(command)).not.toThrow()
  })
})
