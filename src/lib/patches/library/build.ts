/**
 * The pure part of `scripts/gen-patch-library.ts`: packs AMY's voices into banks, lists each
 * distinct voice once with its MD-7 fit, and writes the catalog module. It lives here, typed with
 * the app, because the script reuses the DX7 codec; the app itself never imports it.
 */
import { decodeDx7, encodeDx7, type Dx7Voice } from '../dx7'
import { decodeDx7BankSysex, encodeDx7BankSysex } from '../sysex'
import { md7Fit } from './fit'
import {
  LIBRARY_BANK_VOICES,
  libraryVoiceId,
  type LibraryBank,
  type LibraryGroup,
  type LibraryVoiceEntry,
  type LibraryVoiceId,
} from './types'

const AMY_VOICE_BYTES = 156
/** The parameters a bulk dump carries: every VCED byte but the operator on/off mask. */
const PARAMETER_BYTES = 155
/** AMY voices 0–127 are the MD-7's factory patches 128–255 (ref 08 §2). */
export const AMY_FIRST_LIBRARY_VOICE = 128
export const AMY_VOICES = 1024

/** The bytes two voices must share to count as one: the 155 parameters, name included. */
const parameterKey = (voice: Dx7Voice) => encodeDx7(voice).subarray(0, PARAMETER_BYTES).join(',')

/** AMY's `default-dx7-patches.bin` voices 128–1023 (unpacked, 156 bytes each), by file index. */
function amyLibraryVoices(bin: Uint8Array): { index: number; voice: Dx7Voice }[] {
  if (bin.length !== AMY_VOICES * AMY_VOICE_BYTES) {
    throw new RangeError(`expected ${AMY_VOICES} voices of ${AMY_VOICE_BYTES} bytes`)
  }
  return Array.from({ length: AMY_VOICES - AMY_FIRST_LIBRARY_VOICE }, (_, i) => {
    const index = AMY_FIRST_LIBRARY_VOICE + i
    const at = index * AMY_VOICE_BYTES
    return { index, voice: decodeDx7(bin.subarray(at, at + AMY_VOICE_BYTES)) }
  })
}

/**
 * Packs AMY's voices 128–1023, less the file indices in `excluded`, into 32-voice bulk dumps in
 * the file's order. Throws a `RangeError` for an index outside 128–1023, or when what is left
 * doesn't fill whole banks.
 */
export function packAmyBanks(
  bin: Uint8Array,
  excluded: ReadonlySet<number> = new Set(),
): Uint8Array[] {
  for (const index of excluded) {
    if (!Number.isInteger(index) || index < AMY_FIRST_LIBRARY_VOICE || index >= AMY_VOICES) {
      throw new RangeError(`AMY voice ${index} is not a library voice`)
    }
  }
  const voices = amyLibraryVoices(bin)
    .filter(({ index }) => !excluded.has(index))
    .map(({ voice }) => voice)
  if (voices.length % LIBRARY_BANK_VOICES !== 0) {
    throw new RangeError(`${voices.length} AMY voices don't fill banks of ${LIBRARY_BANK_VOICES}`)
  }
  return Array.from({ length: voices.length / LIBRARY_BANK_VOICES }, (_, bank) =>
    encodeDx7BankSysex(voices.slice(bank * LIBRARY_BANK_VOICES, (bank + 1) * LIBRARY_BANK_VOICES)),
  )
}

/**
 * The file indices of AMY's voices 128–1023 that match a voice in one of `banks` (32-voice bulk
 * dumps) by `parameterKey`. For pinning voices to leave out, without shipping the banks compared.
 */
export function amyVoicesIn(bin: Uint8Array, banks: readonly Uint8Array[]): number[] {
  const keys = new Set(
    banks.flatMap((bytes) => decodeDx7BankSysex(bytes).voices.map((voice) => parameterKey(voice))),
  )
  return amyLibraryVoices(bin)
    .filter(({ voice }) => keys.has(parameterKey(voice)))
    .map(({ index }) => index)
}

/** A DX7 name as the catalog shows it: printable ASCII, runs of spaces as one, trimmed. */
export function libraryVoiceName(name: string): string {
  return name
    .replace(/[^\x20-\x7e]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

export interface BankFile {
  readonly bank: LibraryBank
  readonly bytes: Uint8Array
}

export interface CatalogVoices {
  readonly voices: LibraryVoiceEntry[]
  /** Each voice left out, and the listed voice with the same 155 parameter bytes. */
  readonly duplicates: Record<LibraryVoiceId, LibraryVoiceId>
}

/**
 * Lists every voice of `banks`, in order, except one whose 155 parameter bytes match a voice
 * listed before it: the first copy is the one listed. Throws a `SysexError` for a bank that isn't
 * a valid 32-voice bulk dump.
 */
export function catalogVoices(banks: readonly BankFile[]): CatalogVoices {
  const listed = new Map<string, LibraryVoiceId>()
  const voices: LibraryVoiceEntry[] = []
  const duplicates: Record<LibraryVoiceId, LibraryVoiceId> = {}
  for (const { bank, bytes } of banks) {
    decodeDx7BankSysex(bytes).voices.forEach((voice, slot) => {
      const id = libraryVoiceId(bank.id, slot)
      const key = parameterKey(voice)
      const first = listed.get(key)
      if (first) {
        duplicates[id] = first
        return
      }
      listed.set(key, id)
      voices.push({
        id,
        name: libraryVoiceName(voice.name),
        bank: bank.id,
        slot,
        fit: md7Fit(voice),
      })
    })
  }
  return { voices, duplicates }
}

/**
 * Leaves out each bank that `catalogVoices` would list no voice from, because every voice in it is
 * a copy of one listed from an earlier bank: such a bank adds nothing to search or export.
 */
export function withoutEmptyBanks(banks: readonly BankFile[]): {
  kept: BankFile[]
  skipped: LibraryBank[]
} {
  const listed = new Set(catalogVoices(banks).voices.map((voice) => voice.bank))
  return {
    kept: banks.filter(({ bank }) => listed.has(bank.id)),
    skipped: banks.filter(({ bank }) => !listed.has(bank.id)).map(({ bank }) => bank),
  }
}

export interface CatalogBank extends LibraryBank {
  readonly sha256: string
}

/**
 * The catalog module's source, before Prettier: `header` lines become the opening comment. JSON
 * is valid TypeScript for every value here, so names need no escaping of their own.
 */
export function renderCatalog(
  header: readonly string[],
  groups: readonly LibraryGroup[],
  banks: readonly CatalogBank[],
  { voices, duplicates }: CatalogVoices,
): string {
  const list = (items: readonly unknown[]) => items.map((item) => JSON.stringify(item)).join(',\n')
  const calls = voices
    .map(
      ({ bank, slot, name, fit }) =>
        `voice(${[bank, slot, name, fit].map((arg) => JSON.stringify(arg)).join(', ')})`,
    )
    .join(',\n')
  return `${header.map((line) => `// ${line}`.trimEnd()).join('\n')}
import {
  libraryVoiceId,
  type LibraryBank,
  type LibraryFitCode,
  type LibraryGroup,
  type LibraryVoiceEntry,
  type LibraryVoiceId,
} from './types'

/** A bundled bank and its file's SHA-256, checked before the file is read. */
export interface LibraryCatalogBank extends LibraryBank {
  /** Lower-case hex. */
  readonly sha256: string
}

export const LIBRARY_GROUPS: readonly LibraryGroup[] = [
${list(groups)}
]

export const LIBRARY_BANKS: readonly LibraryCatalogBank[] = [
${list(banks)}
]

// One call per voice keeps TypeScript from typing 1,300 object literals as one union.
const voice = (
  bank: string,
  slot: number,
  name: string,
  fit: readonly LibraryFitCode[],
): LibraryVoiceEntry => ({ id: libraryVoiceId(bank, slot), name, bank, slot, fit })

/** Every distinct voice, in bank order: \`voice(bank, slot, name, fit)\`. */
export const LIBRARY_VOICES: readonly LibraryVoiceEntry[] = [
${calls}
]

/**
 * Voices left out of \`LIBRARY_VOICES\` because their 155 parameter bytes match a listed voice,
 * each with the voice listed instead.
 */
export const LIBRARY_DUPLICATES: Readonly<Record<LibraryVoiceId, LibraryVoiceId>> = ${JSON.stringify(duplicates)}
`
}
