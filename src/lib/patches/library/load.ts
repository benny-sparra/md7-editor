import type { Dx7Voice } from '../dx7'
import { decodeDx7BankSysex } from '../sysex'
import { LIBRARY_BANKS } from './catalog'

/** A 32-voice DX7 bulk dump: 6 header bytes, 4,096 data bytes, checksum and F7. */
export const LIBRARY_BANK_BYTES = 4104

/** Why a library bank could not be loaded. Components turn these codes into text. */
export type LibraryLoadErrorCode =
  /** No bank in the catalog has this id. */
  | 'unknown-bank'
  /** The request failed or the server didn't answer 200. */
  | 'fetch'
  /** The file isn't 4,104 bytes. */
  | 'size'
  /** The file's SHA-256 isn't the catalog's. */
  | 'checksum'
  /** The file isn't a DX7 32-voice bulk dump. */
  | 'format'

export type LibraryBankResult =
  | {
      readonly ok: true
      readonly voices: readonly Dx7Voice[]
      /** The file as fetched, to export as `.syx`. */
      readonly bytes: Uint8Array
    }
  | { readonly ok: false; readonly code: LibraryLoadErrorCode }

type Fetch = (url: string) => Promise<Response>

const fail = (code: LibraryLoadErrorCode): LibraryBankResult => ({ ok: false, code })

/** Reads at most `max + 1` bytes of the body, so an oversized file is refused unread. */
async function readAtMost(response: Response, max: number): Promise<Uint8Array | undefined> {
  const declared = response.headers.get('content-length')
  if (declared !== null && Number(declared) > max) return undefined
  if (!response.body) return new Uint8Array(await response.arrayBuffer())
  const reader = response.body.getReader()
  const bytes = new Uint8Array(max)
  let length = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) return bytes.subarray(0, length)
    if (length + value.length > max) {
      await reader.cancel()
      return undefined
    }
    bytes.set(value, length)
    length += value.length
  }
}

const hex = (bytes: Uint8Array) =>
  Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')

/**
 * Fetches a bank's file from `public/patch-library/` with `fetch`, then checks its size and its
 * SHA-256 against the catalog before decoding it. Never throws: a failure comes back as a code.
 */
export async function loadLibraryBank(
  id: string,
  fetch: Fetch,
  base: string = import.meta.env.BASE_URL,
): Promise<LibraryBankResult> {
  const bank = LIBRARY_BANKS.find((b) => b.id === id)
  if (!bank) return fail('unknown-bank')
  let bytes: Uint8Array | undefined
  try {
    const response = await fetch(`${base}patch-library/${bank.file}`)
    if (!response.ok) return fail('fetch')
    bytes = await readAtMost(response, LIBRARY_BANK_BYTES)
  } catch {
    return fail('fetch')
  }
  if (bytes?.length !== LIBRARY_BANK_BYTES) return fail('size')
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes.slice()))
  if (hex(digest) !== bank.sha256) return fail('checksum')
  try {
    return { ok: true, voices: decodeDx7BankSysex(bytes).voices, bytes }
  } catch {
    return fail('format')
  }
}
