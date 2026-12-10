import { describe, expect, it } from 'vitest'

import { dx7FactoryVoice } from './dx7'
import { dx7ToAmy } from './dx7-amy'
import { FACTORY_PATCHES } from './factory'
import { junoFactoryPatch } from './juno'
import { junoToAmy } from './juno-amy'
import { factoryPatchWire } from './wire'

describe('factoryPatchWire', () => {
  it('gives every factory patch a well-formed AMY string', () => {
    for (const patch of FACTORY_PATCHES) {
      expect(factoryPatchWire(patch)).toMatch(/^[\x21-\x7e]+Z$/)
    }
  })

  it('builds the Juno-106 and DX7 banks from their source parameters', () => {
    expect(factoryPatchWire({ index: 0, bank: 'juno106' })).toBe(junoToAmy(junoFactoryPatch(0)))
    expect(factoryPatchWire({ index: 128, bank: 'dx7' })).toBe(dx7ToAmy(dx7FactoryVoice(128)))
  })

  it('plays the user’s own version when there is one', () => {
    const juno = { ...junoFactoryPatch(0), vcfFreq: 3 }
    expect(factoryPatchWire({ index: 0, bank: 'juno106' }, { juno })).toBe(junoToAmy(juno))
    const dx7 = { ...dx7FactoryVoice(128), algorithm: 5 }
    expect(factoryPatchWire({ index: 128, bank: 'dx7' }, { dx7 })).toBe(dx7ToAmy(dx7))
  })

  it('gives the piano’s voice the 25 oscillators its partials need', () => {
    const oscs = [...factoryPatchWire({ index: 256, bank: 'piano' }).matchAll(/v(\d+)/g)]
    expect(Math.max(...oscs.map((match) => Number(match[1])))).toBe(24)
  })

  it('leaves AMYboard’s MIDI controller mappings out', () => {
    expect(factoryPatchWire({ index: 257, bank: 'amyboard' })).not.toContain('%')
  })
})
