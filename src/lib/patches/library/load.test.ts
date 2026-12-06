import { describe, expect, it, vi } from 'vitest'
import { decodeDx7BankSysex, dx7Checksum } from '../sysex'
import { LIBRARY_BANKS } from './catalog'
import { LIBRARY_BANK_BYTES, loadLibraryBank, type LibraryLoadErrorCode } from './load'

declare const process: {
  getBuiltinModule(id: 'node:fs'): { readFileSync(path: string): Uint8Array }
}
const bank = LIBRARY_BANKS.find((b) => b.id === 'aquanode-1')!
const good = () =>
  new Uint8Array(
    process.getBuiltinModule('node:fs').readFileSync(`public/patch-library/${bank.file}`),
  )

/** A fetch that answers every request with `body`. */
const serve = (body: BodyInit | null, init?: ResponseInit) =>
  vi.fn(async (_url: string) => new Response(body, init))

const failed = (code: LibraryLoadErrorCode) => ({ ok: false, code })

describe('loadLibraryBank', () => {
  it('fetches the bank file and returns its voices and bytes', async () => {
    const fetch = serve(good())
    const result = await loadLibraryBank('aquanode-1', fetch)
    expect(fetch).toHaveBeenCalledWith('/patch-library/aquanode/aquanode-1.syx')
    expect(result).toEqual({ ok: true, voices: decodeDx7BankSysex(good()).voices, bytes: good() })
  })

  it('fetches below the base path', async () => {
    const fetch = serve(good())
    await loadLibraryBank('aquanode-1', fetch, '/md7/')
    expect(fetch).toHaveBeenCalledWith('/md7/patch-library/aquanode/aquanode-1.syx')
  })

  it('refuses a bank the catalog lacks without fetching', async () => {
    const fetch = serve(good())
    expect(await loadLibraryBank('../secrets', fetch)).toEqual(failed('unknown-bank'))
    expect(fetch).not.toHaveBeenCalled()
  })

  it('reports a failed fetch', async () => {
    const offline = vi.fn(async () => {
      throw new TypeError('Failed to fetch')
    })
    expect(await loadLibraryBank('aquanode-1', offline)).toEqual(failed('fetch'))
    expect(await loadLibraryBank('aquanode-1', serve('missing', { status: 404 }))).toEqual(
      failed('fetch'),
    )
  })

  it('refuses a body that breaks off', async () => {
    const broken = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(good().subarray(0, 100))
        controller.error(new TypeError('network'))
      },
    })
    expect(await loadLibraryBank('aquanode-1', serve(broken))).toEqual(failed('fetch'))
  })

  it('refuses a file of the wrong size', async () => {
    const truncated = good().subarray(0, LIBRARY_BANK_BYTES - 100)
    expect(await loadLibraryBank('aquanode-1', serve(truncated))).toEqual(failed('size'))
    expect(await loadLibraryBank('aquanode-1', serve(new Uint8Array(0)))).toEqual(failed('size'))
    const long = new Uint8Array(LIBRARY_BANK_BYTES + 1)
    long.set(good())
    expect(await loadLibraryBank('aquanode-1', serve(long))).toEqual(failed('size'))
  })

  it('stops reading a body larger than a bank', async () => {
    const pull = vi.fn((controller: ReadableStreamDefaultController<Uint8Array>) =>
      controller.enqueue(new Uint8Array(1024)),
    )
    const endless = new ReadableStream<Uint8Array>({ pull })
    expect(await loadLibraryBank('aquanode-1', serve(endless))).toEqual(failed('size'))
    expect(pull.mock.calls.length).toBeLessThan(10)
  })

  it('refuses a body whose declared length is too large, unread', async () => {
    const body = new ReadableStream<Uint8Array>({ pull: () => {} })
    const fetch = serve(body, { headers: { 'content-length': String(1 << 30) } })
    expect(await loadLibraryBank('aquanode-1', fetch)).toEqual(failed('size'))
  })

  it('refuses a file whose checksum is not the pinned one', async () => {
    // Still a valid bulk dump: voice 1's name changes and the dump's own checksum follows.
    const tampered = good()
    tampered[6 + 118] ^= 1
    tampered[LIBRARY_BANK_BYTES - 2] = dx7Checksum(tampered.subarray(6, LIBRARY_BANK_BYTES - 2))
    expect(decodeDx7BankSysex(tampered).voices).toHaveLength(32)
    expect(await loadLibraryBank('aquanode-1', serve(tampered))).toEqual(failed('checksum'))
    expect(await loadLibraryBank('aquanode-2', serve(good()))).toEqual(failed('checksum'))
  })

  it('refuses hostile bytes of the right size', async () => {
    const hostile = new Uint8Array(LIBRARY_BANK_BYTES).fill(0xff)
    expect(await loadLibraryBank('aquanode-1', serve(hostile))).toEqual(failed('checksum'))
  })
})
