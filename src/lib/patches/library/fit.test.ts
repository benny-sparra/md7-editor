import { describe, expect, it } from 'vitest'
import { dx7FactoryVoice, type Dx7Voice } from '../dx7'
import { decodeDx7BankSysex } from '../sysex'
import { LIBRARY_BANKS } from './catalog'
import { md7Fit } from './fit'

declare const process: {
  getBuiltinModule(id: 'node:fs'): { readFileSync(path: string): Uint8Array }
}
const bankVoices = (id: string) => {
  const bank = LIBRARY_BANKS.find((b) => b.id === id)!
  const bytes = process
    .getBuiltinModule('node:fs')
    .readFileSync(`public/patch-library/${bank.file}`)
  return decodeDx7BankSysex(new Uint8Array(bytes)).voices
}

/** A voice using none of the ignored settings, as DX7's INIT VOICE: syncs on, C3. */
function neutral(): Dx7Voice {
  const voice = dx7FactoryVoice(128)
  return {
    ...voice,
    operators: voice.operators.map((op) => ({
      ...op,
      levelScaling: { ...op.levelScaling, leftDepth: 0, rightDepth: 0 },
      rateScaling: 0,
      velocitySensitivity: 0,
    })),
    oscillatorSync: true,
    lfo: { ...voice.lfo, delay: 0, sync: true },
    transpose: 24,
  }
}

function withOperator(voice: Dx7Voice, change: (op: Dx7Voice['operators'][number]) => object) {
  return {
    ...voice,
    operators: voice.operators.map((op, i) => (i === 2 ? { ...op, ...change(op) } : op)),
  }
}

describe('md7Fit', () => {
  it('finds nothing in a voice that uses none of the ignored settings', () => {
    expect(md7Fit(neutral())).toEqual([])
  })

  it('names each ignored setting a voice uses', () => {
    const v = neutral()
    const scaling = (left: number, right: number) =>
      withOperator(v, (op) => ({
        levelScaling: { ...op.levelScaling, leftDepth: left, rightDepth: right },
      }))
    expect(md7Fit(scaling(1, 0))).toEqual(['level-scaling'])
    expect(md7Fit(scaling(0, 99))).toEqual(['level-scaling'])
    expect(md7Fit(withOperator(v, () => ({ rateScaling: 7 })))).toEqual(['rate-scaling'])
    expect(md7Fit(withOperator(v, () => ({ velocitySensitivity: 1 })))).toEqual(['velocity'])
    expect(md7Fit({ ...v, lfo: { ...v.lfo, delay: 1 } })).toEqual(['lfo-delay'])
    expect(md7Fit({ ...v, transpose: 12 })).toEqual(['transpose'])
    expect(md7Fit({ ...v, oscillatorSync: false })).toEqual(['key-sync'])
    expect(md7Fit({ ...v, lfo: { ...v.lfo, sync: false } })).toEqual(['key-sync'])
  })

  it('ignores the curves and break point when the depths are 0', () => {
    const v = withOperator(neutral(), (op) => ({
      levelScaling: { ...op.levelScaling, breakPoint: 60, leftCurve: 3, rightCurve: 1 },
    }))
    expect(md7Fit(v)).toEqual([])
  })

  it('gives every code in order', () => {
    const v = withOperator(neutral(), (op) => ({
      levelScaling: { ...op.levelScaling, rightDepth: 5 },
      rateScaling: 2,
      velocitySensitivity: 3,
    }))
    expect(
      md7Fit({ ...v, oscillatorSync: false, lfo: { ...v.lfo, delay: 40 }, transpose: 30 }),
    ).toEqual(['level-scaling', 'rate-scaling', 'velocity', 'lfo-delay', 'transpose', 'key-sync'])
  })

  it('counts the factory voices as ref 08 §2.2 does', () => {
    const voices = Array.from({ length: 128 }, (_, i) => md7Fit(dx7FactoryVoice(128 + i)))
    expect(voices.filter((fit) => fit.includes('lfo-delay'))).toHaveLength(70)
    expect(voices.filter((fit) => fit.includes('transpose'))).toHaveLength(42)
  })

  it('reads known library voices', () => {
    // E.ORGAN 1 scales operator 2's level to the right (depth 10) and runs its LFO free.
    const organ = bankVoices('amy-01')[10]
    expect(organ.name).toBe('E.ORGAN 1 ')
    expect(organ.operators[1].levelScaling.rightDepth).toBe(10)
    expect(organ.lfo.sync).toBe(false)
    expect(md7Fit(organ)).toEqual(['level-scaling', 'key-sync'])
    // E. ORGAN 5 uses none of them.
    const plain = bankVoices('amy-10')[20]
    expect(plain.name).toBe('E. ORGAN 5')
    expect(md7Fit(plain)).toEqual([])
  })
})
