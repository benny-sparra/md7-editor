import { describe, expect, it } from 'vitest'
import { CardStoreError } from '@/lib/card/card-store'
import { createFakeMd7, fakeSha, type FakeMd7 } from '@/lib/sysex/fake-md7'
import { encodeErrorReply, encodeReply } from '@/lib/sysex/protocol'
import { SessionError, connectMd7 } from '@/lib/sysex/session'
import { describeCardStore } from './card-store-contract'
import { DeviceCardStore, MAX_DEVICE_READ, isSyncingStore } from './device-card-store'

const bytes = (...values: number[]) => new Uint8Array(values)
const sha256 = fakeSha

async function open(fake: FakeMd7) {
  const session = await connectMd7(fake.transport, { timeoutMs: 50, retries: 1, slowRetries: 1 })
  return DeviceCardStore.open(session, { sha256 })
}

function fakeCard(
  files: [string, Uint8Array | string][],
  extra: Parameters<typeof createFakeMd7>[0] = {},
) {
  return createFakeMd7({
    delayMs: 0,
    files: Object.fromEntries(
      files.map(([path, data]) => [
        path,
        typeof data === 'string' ? new TextEncoder().encode(data) : data,
      ]),
    ),
    ...extra,
  })
}

describeCardStore('DeviceCardStore', async (files, options) =>
  open(fakeCard(files, { capabilities: options?.writable === false ? 1 : 3 })),
)

describe('DeviceCardStore', () => {
  it('names itself after the card and says how much room is left', async () => {
    const store = await open(fakeCard([]))
    expect(store.label).toBe('MD7')
    expect(store.freeKib).toBe(500)
    expect(isSyncingStore(store)).toBe(true)
  })

  it('refuses a device with no card', async () => {
    const fake = fakeCard([])
    fake.answer = (request) =>
      request.command === 'cardInfo'
        ? encodeReply(request.seq, 'cardInfo', {
            mounted: false,
            totalKib: 0,
            freeKib: 0,
            serial: 0,
            label: '',
          })
        : undefined
    await expect(open(fake)).rejects.toMatchObject({ code: 'no-card' })
  })

  it('looks a folder up once, however many of its files are asked about', async () => {
    const fake = fakeCard([
      ['a.wav', bytes(1)],
      ['b.wav', bytes(2)],
      ['SETS/x.json', bytes(3)],
    ])
    const store = await open(fake)
    const listings = () => fake.requests.filter((request) => request.command === 'list').length
    const seen: string[] = []
    for await (const entry of store.walk()) seen.push(entry.path)
    expect(seen).toHaveLength(4)
    const walked = listings()
    await store.hash('a.wav')
    await store.read('b.wav')
    await store.readRange('SETS/x.json', 0, 1)
    expect(await store.exists('a.wav')).toBe(true)
    await store.write('c.wav', bytes(4, 5))
    expect(await store.read('c.wav')).toEqual(bytes(4, 5))
    expect(listings()).toBe(walked)
    // Listing on request always asks the device.
    await store.list()
    expect(listings()).toBe(walked + 1)
  })

  it('looks again after a folder is added, removed or renamed in', async () => {
    const store = await open(fakeCard([['a.wav', bytes(1)]]))
    expect(await store.exists('SETS/x.json')).toBe(false)
    await store.write('SETS/x.json', bytes(1))
    expect(await store.exists('SETS/x.json')).toBe(true)
    await store.rename('a.wav', 'b.wav')
    expect(await store.exists('a.wav')).toBe(false)
    expect(await store.exists('b.wav')).toBe(true)
    await store.remove('b.wav')
    expect(await store.exists('b.wav')).toBe(false)
  })

  it('hashes on the device instead of reading the file', async () => {
    const data = new Uint8Array(5000).fill(3)
    const fake = fakeCard([['a.wav', data]])
    const store = await open(fake)
    const hex = Array.from(fakeSha(data), (b) => b.toString(16).padStart(2, '0')).join('')
    expect(await store.hash('a.wav')).toBe(hex)
    expect(fake.requests.map((request) => request.command)).not.toContain('read')
    await expect(store.hash('missing.wav')).rejects.toMatchObject({ code: 'not-found' })
  })

  it('keeps one sync open for every write inside sync(), and ends it once', async () => {
    const fake = fakeCard([])
    const store = await open(fake)
    await store.sync(async () => {
      await store.write('a.wav', bytes(1, 2, 3))
      await store.write('b.wav', bytes(4))
      await store.write('SETS/x.json.tmp', 'x')
      await store.rename('SETS/x.json.tmp', 'SETS/x.json')
    })
    const commands = fake.requests.map((request) => request.command)
    expect(commands.filter((command) => command === 'syncBegin')).toHaveLength(1)
    expect(commands.filter((command) => command === 'syncEnd')).toHaveLength(1)
    expect(commands.at(-1)).toBe('syncEnd')
    expect(fake.syncing).toBe(false)
    expect([...fake.files.keys()]).toEqual(['a.wav', 'b.wav', 'SETS/x.json'])
  })

  it('opens and closes its own sync around a write made outside sync()', async () => {
    const fake = fakeCard([])
    const store = await open(fake)
    await Promise.all([store.write('a.wav', bytes(1)), store.write('b.wav', bytes(2))])
    const commands = fake.requests.map((request) => request.command)
    expect(commands.filter((command) => command === 'syncBegin')).toHaveLength(2)
    expect(commands.filter((command) => command === 'syncEnd')).toHaveLength(2)
    expect(fake.syncing).toBe(false)
  })

  it('ends the sync, and reports the first failure, when a write fails', async () => {
    const fake = fakeCard([], { strict: true })
    const store = await open(fake)
    await expect(
      store.sync(async () => {
        await store.write('a.wav', bytes(1))
        await store.write('deep/b.wav', bytes(2))
      }),
    ).rejects.toMatchObject({ code: 'invalid-path' })
    expect(fake.syncing).toBe(false)
    expect([...fake.files.keys()]).toEqual(['a.wav'])
  })

  it('stops at the next write when told to, leaving the card as it was', async () => {
    const fake = fakeCard([['old.wav', bytes(9)]])
    const store = await open(fake)
    const controller = new AbortController()
    const written: number[] = []
    await expect(
      store.sync(
        async () => {
          await store.write('a.wav', new Uint8Array(1000))
          controller.abort()
          await store.write('b.wav', bytes(1))
        },
        { signal: controller.signal, onProgress: (done) => written.push(done) },
      ),
    ).rejects.toMatchObject({ code: 'aborted' })
    expect(written.at(-1)).toBe(1000)
    expect([...fake.files.keys()]).toEqual(['old.wav', 'a.wav'])
    expect(fake.syncing).toBe(false)
  })

  it('carries the device’s reason as the cause of an error it can’t name', async () => {
    const fake = fakeCard([])
    const store = await open(fake)
    // A card refused by the device, with no better word for it than the store has.
    fake.answer = (request) =>
      request.command === 'syncBegin' ? encodeErrorReply(request.seq, 0x2a, 'busy') : undefined
    const error = await store.write('a.wav', bytes(1)).catch((e: unknown) => e)
    expect(error).toBeInstanceOf(CardStoreError)
    expect((error as CardStoreError).code).toBe('unknown')
    expect(((error as CardStoreError).cause as SessionError).code).toBe('busy')
  })

  it('maps the device’s refusals to the store’s codes', async () => {
    const fake = fakeCard([], { strict: true })
    const store = await open(fake)
    await expect(store.write('SETS/deep/x.json', 'x')).rejects.toMatchObject({
      code: 'invalid-path',
    })
    await expect(store.write('a.part', 'x')).rejects.toMatchObject({ code: 'invalid-path' })
    await expect(store.write(`${'a'.repeat(64)}.wav`, 'x')).rejects.toMatchObject({
      code: 'invalid-path',
    })
    fake.answer = (request) =>
      request.command === 'writeBegin' ? encodeErrorReply(request.seq, 0x24, 'no-space') : undefined
    await expect(store.write('a.wav', 'x')).rejects.toMatchObject({ code: 'quota' })
  })

  it('walks past a folder the device refuses to list', async () => {
    const fake = fakeCard([
      ['odd/a.wav', bytes(1)],
      ['ok/b.wav', bytes(2)],
    ])
    const store = await open(fake)
    fake.answer = (request) =>
      request.command === 'list' && request.data.dir === 'odd'
        ? encodeErrorReply(request.seq, 0x21, 'invalid-path')
        : undefined
    const seen: string[] = []
    for await (const entry of store.walk()) seen.push(entry.path)
    expect(seen).toEqual(['odd', 'ok', 'ok/b.wav'])
  })

  it('removes the files of a folder; the folder itself stays on the device', async () => {
    const fake = fakeCard([
      ['SETS/a.json', '1'],
      ['SETS/b.json', '2'],
      ['keep.wav', bytes(1)],
    ])
    const store = await open(fake)
    await store.remove('SETS')
    expect([...fake.files.keys()]).toEqual(['keep.wav'])
  })
})

describe('DeviceCardStore with hostile input', () => {
  const entries = (fake: FakeMd7, listing: unknown[]) => {
    fake.answer = (request) =>
      request.command === 'list'
        ? encodeReply(request.seq, 'list', {
            total: listing.length,
            entries: listing as never,
          })
        : undefined
  }

  it('never turns a listing name that leads elsewhere into a path', async () => {
    for (const name of ['..', '.', 'a/b', 'a\\b', '']) {
      const fake = fakeCard([])
      const store = await open(fake)
      entries(fake, [{ kind: 'file', size: 1, modified: 0, name }])
      // The session drops the message, so the listing times out instead of returning it.
      await expect(store.list()).rejects.toMatchObject({ cause: { code: 'timeout' } })
    }
  })

  it('refuses paths that climb out, with no request sent', async () => {
    const fake = fakeCard([['a.wav', bytes(1)]])
    const store = await open(fake)
    const before = fake.requests.length
    for (const run of [
      () => store.read('../x'),
      () => store.list('a/../..'),
      () => store.write('../x', 'x'),
      () => store.remove('x/../../y'),
      () => store.rename('a.wav', '../b.wav'),
      () => store.hash('..'),
    ]) {
      await expect(run()).rejects.toMatchObject({ code: 'invalid-path' })
    }
    expect(fake.requests.length).toBe(before)
  })

  it('won’t read a file the device claims is larger than it should be', async () => {
    const fake = fakeCard([])
    const store = await open(fake)
    entries(fake, [{ kind: 'file', size: MAX_DEVICE_READ + 1, modified: 0, name: 'huge.wav' }])
    await expect(store.read('huge.wav')).rejects.toMatchObject({ code: 'quota' })
    expect(fake.requests.some((request) => request.command === 'read')).toBe(false)
  })

  it('treats more data than was asked for as a bad reply', async () => {
    const fake = fakeCard([['a.wav', bytes(1, 2, 3, 4)]])
    const store = await open(fake)
    fake.answer = (request) =>
      request.command === 'read'
        ? encodeReply(request.seq, 'read', { offset: 0, data: bytes(1, 2, 3, 4, 5, 6) })
        : undefined
    const error = await store.read('a.wav').catch((e: unknown) => e)
    expect(((error as CardStoreError).cause as SessionError).code).toBe('bad-reply')
  })

  it('treats a read that comes back at the wrong offset as a bad reply', async () => {
    const fake = fakeCard([['a.wav', bytes(1, 2, 3, 4)]])
    const store = await open(fake)
    fake.answer = (request) =>
      request.command === 'read'
        ? encodeReply(request.seq, 'read', { offset: 2, data: bytes(1, 2, 3, 4) })
        : undefined
    await expect(store.read('a.wav')).rejects.toBeDefined()
  })

  it('hands back nothing for ranges outside the file, and negative ones', async () => {
    const store = await open(fakeCard([['a.wav', bytes(1, 2, 3)]]))
    expect(await store.readRange('a.wav', 99, 4)).toEqual(bytes())
    expect(await store.readRange('a.wav', -5, 2)).toEqual(bytes(1, 2))
    expect(await store.readRange('a.wav', 0, -1)).toEqual(bytes())
    expect(await store.readRange('a.wav', Number.NaN, 2)).toEqual(bytes())
  })

  it('doesn’t loop on a listing that never reaches its total', async () => {
    const fake = fakeCard([])
    const store = await open(fake)
    fake.answer = (request) =>
      request.command === 'list'
        ? encodeReply(request.seq, 'list', { total: 5, entries: [] })
        : undefined
    await expect(store.list()).rejects.toBeDefined()
  })
})
