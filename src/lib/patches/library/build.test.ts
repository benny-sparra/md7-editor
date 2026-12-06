import { describe, expect, it } from 'vitest'
import { decodeDx7, dx7FactoryVoice, encodeDx7 } from '../dx7'
import { decodeDx7BankSysex, encodeDx7BankSysex } from '../sysex'
import {
  AMY_FIRST_LIBRARY_VOICE,
  AMY_VOICES,
  amyVoicesIn,
  catalogVoices,
  libraryVoiceName,
  packAmyBanks,
  renderCatalog,
  withoutEmptyBanks,
} from './build'

/** A stand-in for `default-dx7-patches.bin`: factory voice `128 + i % 128`, renamed `V<i>`. */
function amyBin(): Uint8Array {
  const bin = new Uint8Array(AMY_VOICES * 156)
  for (let i = 0; i < AMY_VOICES; i++) {
    const voice = { ...dx7FactoryVoice(128 + (i % 128)), name: `V${i}` }
    bin.set(encodeDx7(voice), i * 156)
  }
  return bin
}

const bank = (id: string) => ({ id, group: 'test', name: id, file: `test/${id}.syx` })

describe('packAmyBanks', () => {
  it('packs voices 128–1023 into 28 bulk dumps in order, which decode to the same voices', () => {
    const bin = amyBin()
    const banks = packAmyBanks(bin)
    expect(banks).toHaveLength(28)
    banks.forEach((bytes, b) => {
      expect(bytes).toHaveLength(4104)
      decodeDx7BankSysex(bytes).voices.forEach((voice, slot) => {
        const at = (AMY_FIRST_LIBRARY_VOICE + b * 32 + slot) * 156
        expect(voice).toEqual(decodeDx7(bin.subarray(at, at + 156)))
      })
    })
  })

  it('refuses a file that is not 1,024 voices', () => {
    expect(() => packAmyBanks(new Uint8Array(156 * 1023))).toThrow(RangeError)
  })

  it('leaves out the voices excluded, packing the rest in order', () => {
    const bin = amyBin()
    // Voices 128–991 out: the last 32 voices make one bank.
    const excluded = new Set(Array.from({ length: 864 }, (_, i) => 128 + i))
    const banks = packAmyBanks(bin, excluded)
    expect(banks).toHaveLength(1)
    expect(decodeDx7BankSysex(banks[0]).voices.map((voice) => voice.name.trim())).toEqual(
      Array.from({ length: 32 }, (_, i) => `V${992 + i}`),
    )
  })

  it('refuses an excluded voice outside 128–1023, or a remainder that is not whole banks', () => {
    const bin = amyBin()
    expect(() => packAmyBanks(bin, new Set([127]))).toThrow('AMY voice 127 is not a library voice')
    expect(() => packAmyBanks(bin, new Set([1024]))).toThrow(RangeError)
    expect(() => packAmyBanks(bin, new Set([128]))).toThrow("895 AMY voices don't fill banks of 32")
  })
})

describe('amyVoicesIn', () => {
  it('finds the AMY voices whose 155 parameter bytes match a voice in the banks given', () => {
    const bin = amyBin()
    const at = (index: number) => decodeDx7(bin.subarray(index * 156, (index + 1) * 156))
    const voices = Array.from({ length: 32 }, (_, i) => ({
      ...dx7FactoryVoice(200),
      name: `X${i}`,
    }))
    voices[0] = at(130)
    voices[1] = at(1023)
    voices[2] = at(5) // Not a library voice.
    voices[3] = { ...at(140), name: 'RENAMED' } // Same settings, another name.
    expect(amyVoicesIn(bin, [encodeDx7BankSysex(voices)])).toEqual([130, 1023])
  })
})

describe('catalogVoices', () => {
  const voices = Array.from({ length: 32 }, (_, i) => ({
    ...dx7FactoryVoice(128 + i),
    name: `VOICE ${i}`,
  }))

  it('lists each distinct voice once, keeping the first copy', () => {
    const copy = voices.map((voice, i) => ({ ...voice, name: `OTHER ${i}` }))
    copy[3] = voices[7]
    copy[4] = voices[4] // Same as bank "a" slot 4.
    const { voices: listed, duplicates } = catalogVoices([
      { bank: bank('a'), bytes: encodeDx7BankSysex(voices) },
      { bank: bank('b'), bytes: encodeDx7BankSysex(copy) },
    ])
    expect(duplicates).toEqual({ 'b:3': 'a:7', 'b:4': 'a:4' })
    expect(listed).toHaveLength(62)
    expect(listed[0]).toMatchObject({ id: 'a:0', name: 'VOICE 0', bank: 'a', slot: 0 })
    expect(listed.some((voice) => voice.id === 'b:3')).toBe(false)
  })

  it('treats voices that differ only in name as different', () => {
    const renamed = voices.map((voice) => ({ ...voice, name: `${voice.name}x` }))
    const { duplicates } = catalogVoices([
      { bank: bank('a'), bytes: encodeDx7BankSysex(voices) },
      { bank: bank('b'), bytes: encodeDx7BankSysex(renamed) },
    ])
    expect(duplicates).toEqual({})
  })

  it('refuses a bank that is not a bulk dump', () => {
    expect(() => catalogVoices([{ bank: bank('a'), bytes: new Uint8Array(4104) }])).toThrow(
      'header',
    )
  })
})

describe('withoutEmptyBanks', () => {
  const voices = Array.from({ length: 32 }, (_, i) => ({
    ...dx7FactoryVoice(128 + i),
    name: `VOICE ${i}`,
  }))
  const reversed = encodeDx7BankSysex(voices.toReversed())

  it('leaves out a bank whose every voice is listed from an earlier one', () => {
    const files = [
      { bank: bank('a'), bytes: encodeDx7BankSysex(voices) },
      { bank: bank('copy'), bytes: reversed },
      { bank: bank('c'), bytes: encodeDx7BankSysex(voices.map((v) => ({ ...v, name: 'NEW' }))) },
    ]
    const { kept, skipped } = withoutEmptyBanks(files)
    expect(kept.map((file) => file.bank.id)).toEqual(['a', 'c'])
    expect(skipped.map((item) => item.id)).toEqual(['copy'])
    // Leaving it out lists the same voices.
    expect(catalogVoices(kept).voices).toEqual(catalogVoices(files).voices)
  })

  it('keeps a bank with one voice of its own', () => {
    const one = voices.toReversed()
    one[0] = { ...one[0], name: 'MINE' }
    const { kept, skipped } = withoutEmptyBanks([
      { bank: bank('a'), bytes: encodeDx7BankSysex(voices) },
      { bank: bank('b'), bytes: encodeDx7BankSysex(one) },
    ])
    expect(kept.map((file) => file.bank.id)).toEqual(['a', 'b'])
    expect(skipped).toEqual([])
  })
})

describe('libraryVoiceName', () => {
  it('keeps printable ASCII, collapses spaces and trims', () => {
    expect(libraryVoiceName(' BRASS   1 ')).toBe('BRASS 1')
    expect(libraryVoiceName('E.PNO\x00\x7f\x1b 2')).toBe('E.PNO 2')
    expect(libraryVoiceName('          ')).toBe('')
  })
})

describe('renderCatalog', () => {
  it('writes the header and every list as TypeScript', () => {
    const source = renderCatalog(
      ['Generated.', ''],
      [{ id: 'g', name: "It's", sourceUrl: 'https://example.org', licence: 'CC0-1.0' }],
      [{ ...bank('a'), sha256: '00' }],
      { voices: [{ id: 'a:0', name: 'A\\"B', bank: 'a', slot: 0, fit: [] }], duplicates: {} },
    )
    expect(source).toMatch(/^\/\/ Generated\.\n\/\/\nimport {\n  libraryVoiceId,/)
    expect(source).toContain(String.raw`voice("a", 0, "A\\\"B", [])`)
    expect(source).toContain(`{"id":"g","name":"It's",`)
    expect(source).toContain(
      'LIBRARY_DUPLICATES: Readonly<Record<LibraryVoiceId, LibraryVoiceId>> = {}',
    )
  })
})
