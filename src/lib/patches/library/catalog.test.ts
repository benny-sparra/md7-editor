import { describe, expect, it } from 'vitest'
import {
  SysexError,
  decodeDx7BankSysex,
  decodeDx7VoiceSysex,
  encodeDx7BankSysex,
  encodeDx7VoiceSysex,
} from '../sysex'
import { catalogVoices } from './build'
import { LIBRARY_BANKS, LIBRARY_DUPLICATES, LIBRARY_GROUPS, LIBRARY_VOICES } from './catalog'
import { LIBRARY_BANK_BYTES } from './load'
import {
  LIBRARY_BANK_VOICES,
  LIBRARY_FIT_CODES,
  parseLibraryVoiceId,
  type LibraryLicence,
} from './types'

// The bank files are read from disk (Vitest runs from the repository root). The app's tsconfig has
// no Node types, hence the declaration.
declare const process: {
  getBuiltinModule(id: 'node:fs'): { readFileSync(path: string): Uint8Array }
}
const readBank = (file: string) =>
  new Uint8Array(process.getBuiltinModule('node:fs').readFileSync(`public/patch-library/${file}`))
const files = LIBRARY_BANKS.map((bank) => ({ bank, bytes: readBank(bank.file) }))

const sha256 = async (bytes: Uint8Array) =>
  Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes.slice())), (b) =>
    b.toString(16).padStart(2, '0'),
  ).join('')

const LICENCES: readonly LibraryLicence[] = ['MIT', 'CC0-1.0']

describe('library catalog', () => {
  it('bundles 4 FM-1, 11 Aquanode and 28 AMY banks', () => {
    const count = (group: string) => LIBRARY_BANKS.filter((bank) => bank.group === group).length
    expect(LIBRARY_GROUPS.map((group) => group.id)).toEqual(['fm1', 'aquanode', 'amy'])
    expect([count('fm1'), count('aquanode'), count('amy')]).toEqual([4, 11, 28])
    expect(LIBRARY_BANKS.filter((bank) => bank.group === 'amy').map((bank) => bank.name)).toEqual(
      Array.from({ length: 28 }, (_, i) => `AMY ${String(i + 1).padStart(2, '0')}`),
    )
  })

  it('credits every group with an https source and a known licence', () => {
    for (const group of LIBRARY_GROUPS) {
      expect(group.sourceUrl).toMatch(/^https:\/\/github\.com\//)
      expect(LICENCES).toContain(group.licence)
    }
  })

  it('gives banks unique ids and files inside their group folder', () => {
    const ids = LIBRARY_BANKS.map((bank) => bank.id)
    expect(new Set(ids).size).toBe(ids.length)
    for (const bank of LIBRARY_BANKS) {
      expect(bank.id).toMatch(/^[a-z0-9-]+$/)
      expect(bank.file).toBe(`${bank.group}/${bank.id}.syx`)
      expect(LIBRARY_GROUPS.some((group) => group.id === bank.group)).toBe(true)
    }
  })

  it('has every bank file at 4,104 bytes with the pinned SHA-256', async () => {
    const found = await Promise.all(
      files.map(async ({ bank, bytes }) => [bank.id, bytes.length, await sha256(bytes)]),
    )
    expect(found).toEqual(LIBRARY_BANKS.map((bank) => [bank.id, LIBRARY_BANK_BYTES, bank.sha256]))
  })

  it('reads back every bank as 32 voices that encode to the same voices', () => {
    const outOfRange: string[] = []
    for (const { bank, bytes } of files) {
      const { voices } = decodeDx7BankSysex(bytes)
      expect(voices).toHaveLength(LIBRARY_BANK_VOICES)
      voices.forEach((voice, slot) => {
        try {
          expect(decodeDx7VoiceSysex(encodeDx7VoiceSysex(voice)).voice).toEqual(voice)
        } catch (error) {
          if (!(error instanceof SysexError)) throw error
          outOfRange.push(`${bank.id}:${slot}`)
        }
      })
    }
    // These carry values past the data sheet's ranges (such as LFO speed 127), which a DX7 and
    // Dexed accept in a bank but `encodeDx7*` refuses. Their banks export as the original file.
    expect(outOfRange).toEqual([
      'fm1-1:22',
      'fm1-2:3',
      'fm1-2:14',
      'fm1-3:12',
      'fm1-3:20',
      'fm1-4:13',
      'fm1-4:18',
      'fm1-4:19',
      'fm1-4:20',
      'fm1-4:23',
      'fm1-4:27',
      'aquanode-2:18',
      'aquanode-aquazone:18',
    ])
  })

  it('packed the AMY banks as a DX7 writes them', () => {
    for (const { bytes } of files.filter((file) => file.bank.group === 'amy')) {
      expect(encodeDx7BankSysex(decodeDx7BankSysex(bytes).voices)).toEqual(bytes)
    }
  })

  it('matches the bank files: each distinct voice once, with its fit', () => {
    const built = catalogVoices(files)
    expect(LIBRARY_VOICES).toEqual(built.voices)
    expect(LIBRARY_DUPLICATES).toEqual(built.duplicates)
    expect(LIBRARY_VOICES.length + Object.keys(LIBRARY_DUPLICATES).length).toBe(43 * 32)
  })

  it('lists only the AMY voices no other bank has', () => {
    const amy = Object.entries(LIBRARY_DUPLICATES).filter(([id]) => id.startsWith('amy-'))
    expect(amy).toEqual([
      ['amy-01:21', 'fm1-4:17'],
      ['amy-03:26', 'fm1-4:10'],
      ['amy-03:29', 'fm1-4:9'],
    ])
  })

  it('gives voices ids that parse back, and fit codes in order', () => {
    for (const voice of LIBRARY_VOICES) {
      expect(parseLibraryVoiceId(voice.id)).toEqual({ bank: voice.bank, slot: voice.slot })
      expect(voice.fit).toEqual(LIBRARY_FIT_CODES.filter((code) => voice.fit.includes(code)))
    }
  })
})
