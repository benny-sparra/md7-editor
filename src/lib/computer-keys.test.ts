import { describe, expect, it } from 'vitest'

import { KIT_KEY_CODES, computerKeyLabel, kitKeyForCode } from '@/lib/computer-keys'

describe('computer keys', () => {
  it('maps the home row to white keys and the row above to black keys', () => {
    expect(KIT_KEY_CODES).toHaveLength(13)
    expect(kitKeyForCode('KeyA')).toBe(0)
    expect(kitKeyForCode('KeyW')).toBe(1)
    expect(kitKeyForCode('KeyK')).toBe(12)
    expect(kitKeyForCode('KeyQ')).toBeNull()
    expect(kitKeyForCode('Digit1')).toBeNull()
  })

  it('labels keys by the layout, falling back to QWERTY', () => {
    expect(computerKeyLabel(0)).toBe('A')
    expect(computerKeyLabel(1)).toBe('W')
    // AZERTY prints Q on the physical A key and Z on W.
    const azerty = new Map([
      ['KeyA', 'q'],
      ['KeyW', 'z'],
    ])
    expect(computerKeyLabel(0, azerty)).toBe('Q')
    expect(computerKeyLabel(1, azerty)).toBe('Z')
    expect(computerKeyLabel(2, azerty)).toBe('S')
  })
})
