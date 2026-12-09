import { describe, expect, it } from 'vitest'

import { demoTreeDump } from './demo'
import { modeFromLog, pageFromTree } from './page'
import { TreeReader, type ScreenNode, type ScreenTree } from './tree'

function treeOf(...texts: string[]): ScreenTree {
  const base: Omit<ScreenNode, 'index' | 'parent' | 'text' | 'kind'> = {
    x1: 0,
    y1: 0,
    x2: 10,
    y2: 10,
    radius: 0,
    borderWidth: 0,
    borderColour: '000000',
    borderOpacity: 0,
    background: '000000',
    backgroundOpacity: 0,
    opacity: 255,
    fontSize: 12,
    textColour: 'ffffff',
    textAlign: 'left',
    clipCorner: false,
  }
  return {
    nodes: [
      { ...base, index: 0, parent: -1, kind: 'object', text: '' },
      ...texts.map((text, i) => ({
        ...base,
        index: i + 1,
        parent: 0,
        kind: 'label' as const,
        text,
      })),
    ],
  }
}

describe('pageFromTree', () => {
  it('recognises the demo page as Free Play', () => {
    const [event] = new TreeReader().push(demoTreeDump())
    expect(event?.type === 'tree' && pageFromTree(event.tree)).toBe('free-play')
  })

  it.each([
    [['STRUM', 'FILT', 'RES', 'KBD', 'ENV'], 'free-play'],
    [['Drum Looper', 'BPM', '120'], 'drum-looper'],
    [['BEAT & SAMPLER'], 'beat-sampler'],
    [['LOOP BARS', '4'], 'sequencer'],
    [['M0 TRACK 1'], 'sequencer'],
    [['Turntable', 'READY'], 'turntable'],
    [['MIDI / USB'], 'midi'],
    [['LED Bright', 'Dual Out'], 'settings'],
    [['Free Play', 'Drum Looper', 'Sequencer', 'Speaker'], 'mode-menu'],
    [['FILT', 'RES', 'KBD', 'Sound FX', 'M0 select  AUX2 exit'], 'sound-browser'],
    [['something new'], 'unknown'],
  ] as const)('reads %j as %s', (texts, page) => {
    expect(pageFromTree(treeOf(...texts))).toBe(page)
  })

  it('falls back to the logged mode when no label settles it', () => {
    expect(pageFromTree(treeOf('PLAYING'), 'turntable')).toBe('turntable')
  })
})

describe('modeFromLog', () => {
  it('reads the mode Board A switched to', () => {
    expect(modeFromLog('I (1200) SYNTH: Mode switch: Free Play → Looper')).toBe('drum-looper')
    expect(modeFromLog('I (1200) SYNTH: Mode switch: Looper → MIDI / USB')).toBe('midi')
    expect(modeFromLog('I (1200) SYNTH: Mode switch: Looper → Chord')).toBe('unknown')
  })

  it('ignores other lines', () => {
    expect(modeFromLog('I (1200) SYNTH: SIM: dump UI tree')).toBeNull()
  })
})
