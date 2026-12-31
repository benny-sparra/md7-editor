import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createFakeMd7, fakeSha, type FakeMd7 } from '@/lib/sysex/fake-md7'
import { encodeErrorReply, encodeNotice, encodeReply } from '@/lib/sysex/protocol'
import {
  SessionError,
  connectMd7,
  type CardFile,
  type CardInfo,
  type DeviceInfo,
  type SessionErrorCode,
  type SessionEvent,
  type SessionOptions,
  type TransferOptions,
} from '@/lib/sysex/session'

const bytes = (length: number, from = 0) => Uint8Array.from({ length }, (_, i) => (i + from) % 251)

/** Runs the timers until `promise` settles. */
async function run<T>(promise: Promise<T>): Promise<T> {
  const state = { settled: false }
  void Promise.allSettled([promise]).then(() => {
    state.settled = true
  })
  while (!state.settled) await vi.advanceTimersByTimeAsync(1)
  return promise
}

/** The code a promise rejects with. */
const code = (promise: Promise<unknown>) =>
  run(
    promise.then(
      () => 'resolved' as const,
      (error: unknown): SessionErrorCode => {
        expect(error).toBeInstanceOf(SessionError)
        return (error as SessionError).code
      },
    ),
  )

async function connect(fake: FakeMd7, options?: SessionOptions) {
  const session = await run(connectMd7(fake.transport, options))
  const events: SessionEvent[] = []
  session.on((event) => events.push(event))
  return { session, events }
}

const commands = (fake: FakeMd7) => fake.requests.map((request) => request.command)
const chunkOffsets = (fake: FakeMd7) =>
  fake.requests.flatMap((r) => (r.command === 'writeChunk' ? [r.data.offset / 384] : []))

/** Loses the first `times` messages that `match`. */
const first = (
  match: (request: FakeMd7['requests'][number]) => boolean,
  times = 1,
): FakeMd7['loseReply'] => {
  let left = times
  return (request) => left > 0 && match(request) && left-- > 0
}

beforeEach(() => {
  vi.useFakeTimers()
})

afterEach(() => {
  vi.useRealTimers()
})

describe('connecting', () => {
  it('says HELLO and keeps what the device can do', async () => {
    const { session } = await connect(createFakeMd7({ capabilities: 0b101 }))
    expect(session.device).toEqual<DeviceInfo>({
      boardC: [1, 2, 0],
      boardA: [1, 1, 0],
      boardB: null,
      capabilities: {
        cardRead: true,
        cardWrite: false,
        params: true,
        screenState: false,
        screenTiles: false,
        paramPages: false,
        patchEdits: false,
        patchLive: false,
      },
      maxMessage: 512,
      maxChunk: 384,
    })
  })

  it('refuses what HELLO ruled out, without sending it', async () => {
    const fake = createFakeMd7({ capabilities: 0 })
    const { session } = await connect(fake)
    const refused = [
      session.cardInfo(),
      session.list(''),
      session.hash('a'),
      session.read('a'),
      session.writeFile('a', bytes(1), fakeSha(bytes(1))),
      session.remove('a'),
      session.rename('a', 'b'),
      session.syncBegin(),
      session.paramGet(0, 0),
      session.paramDump(0),
      session.screenSubscribe({ state: true, tiles: false }),
      session.screenSubscribe({ state: false, tiles: false }),
      session.modeSet(2),
      session.patchEdit(0, 'v0Z'),
    ].map(code)
    expect(await Promise.all(refused)).toEqual(refused.map(() => 'not-supported'))
    expect(commands(fake)).toEqual(['hello'])
  })

  it('refuses values the wire cannot carry, without sending them', async () => {
    const fake = createFakeMd7()
    const { session } = await connect(fake)
    expect(await code(session.hash('a'.repeat(64)))).toBe('bad-argument')
    expect(await code(session.read('é.wav'))).toBe('bad-argument')
    expect(commands(fake)).toEqual(['hello'])
  })

  it('cuts chunks to what fits the device limits', async () => {
    const fake = createFakeMd7({ maxChunk: 100 })
    const { session } = await connect(fake)
    expect(session.device.maxChunk).toBe(100)

    const small = createFakeMd7()
    small.answer = (request) =>
      encodeReply(request.seq, 'hello', {
        protocol: 1,
        boardC: null,
        boardA: null,
        boardB: null,
        capabilities: 3,
        maxMessage: 128,
        maxChunk: 16000,
      })
    const limited = await connect(small)
    expect(limited.session.device.maxChunk).toBe(94)
  })

  it.each([
    ['a chunk length of 0', { protocol: 1, maxMessage: 512, maxChunk: 0 }, 'bad-reply'],
    ['no room for a message', { protocol: 1, maxMessage: 20, maxChunk: 384 }, 'bad-reply'],
    ['another protocol', { protocol: 2, maxMessage: 512, maxChunk: 384 }, 'bad-version'],
  ])('refuses %s', async (_, reply, expected) => {
    const fake = createFakeMd7()
    fake.answer = ({ seq }) =>
      encodeReply(seq, 'hello', {
        boardC: null,
        boardA: null,
        boardB: null,
        capabilities: 3,
        ...reply,
      })
    expect(await code(connectMd7(fake.transport))).toBe(expected)
  })

  it.each([
    ['a NAK bad-version', (reply: Uint8Array) => reply],
    ['a header of another version', (reply: Uint8Array) => ((reply[4] = 2), reply)],
  ])('reports %s', async (_, change) => {
    const fake = createFakeMd7()
    fake.answer = ({ seq }) => change(encodeErrorReply(seq, 0x01, 'bad-version'))
    expect(await code(connectMd7(fake.transport))).toBe('bad-version')
  })

  it('gives up when nothing answers', async () => {
    const fake = createFakeMd7()
    fake.loseRequest = () => true
    expect(await code(connectMd7(fake.transport))).toBe('timeout')
    expect(commands(fake)).toEqual(['hello', 'hello', 'hello', 'hello'])
    expect(vi.getTimerCount()).toBe(0)
  })
})

describe('retries', () => {
  it('resends with the same seq after a second, and acts once', async () => {
    const fake = createFakeMd7({ files: { 'a.wav': bytes(3) } })
    const { session } = await connect(fake)
    await run(session.syncBegin())
    fake.loseReply = first((r) => r.command === 'rename')
    const done = session.rename('a.wav', 'b.wav')
    await vi.advanceTimersByTimeAsync(999)
    expect(commands(fake).filter((c) => c === 'rename')).toHaveLength(1)
    await run(done)
    const sent = fake.requests.filter((r) => r.command === 'rename')
    expect(sent).toHaveLength(2)
    expect(sent[1].seq).toBe(sent[0].seq)
    // The second was a repeat: had it run, `a.wav` would be not-found.
    expect([...fake.files.keys()]).toEqual(['b.wav'])
  })

  it('sends nothing else, PING included, while a resend is pending', async () => {
    const fake = createFakeMd7()
    const { session } = await connect(fake)
    await run(session.syncBegin())
    fake.loseRequest = first((r) => r.command === 'cardInfo', 3)
    const info = session.cardInfo()
    const other = session.list('')
    await run(Promise.all([info, other]))
    expect(commands(fake).slice(2)).toEqual([
      'cardInfo',
      'cardInfo',
      'cardInfo',
      'cardInfo',
      'list',
    ])
  })

  it('times out after the retries, then carries on', async () => {
    const fake = createFakeMd7()
    const { session } = await connect(fake, { retries: 1, timeoutMs: 50 })
    fake.loseReply = (r) => r.command === 'paramGet' || r.command === 'ping'
    fake.loseRequest = (r) => r.command === 'read'
    expect(await code(session.read('a'))).toBe('timeout')
    fake.loseRequest = () => false
    const info: CardInfo = await run(session.cardInfo())
    expect(info.label).toBe('MD7')
  })

  it('waits longer for the slow commands', async () => {
    const fake = createFakeMd7({ files: { 'big.wav': bytes(10) } })
    const { session } = await connect(fake)
    fake.loseReply = first((r) => r.command === 'hash', 10)
    expect(await run(session.hash('big.wav'))).toEqual(fakeSha(bytes(10)))
    expect(commands(fake).filter((c) => c === 'hash')).toHaveLength(11)
  })

  it('pipelines reads, resending the ones that get no reply one at a time', async () => {
    const content = bytes(384 * 8 + 5)
    const fake = createFakeMd7({ files: { a: content } })
    const { session } = await connect(fake)
    const lost = new Set([0, 384, 768])
    fake.loseReply = (r) => r.command === 'read' && lost.delete(r.data.offset)
    expect(await run(session.read('a'))).toEqual(content)
  })
})

describe('the window', () => {
  it('keeps four chunks in flight, and no more', async () => {
    const fake = createFakeMd7({ files: { a: bytes(384 * 10) }, delayMs: 10 })
    const { session } = await connect(fake)
    const progress: number[] = []
    const done = session.read('a', 0, 384 * 10, { onProgress: (n) => progress.push(n) })
    expect(commands(fake)).toHaveLength(1 + 4)
    await vi.advanceTimersByTimeAsync(10)
    expect(commands(fake)).toHaveLength(1 + 8)
    expect(await run(done)).toEqual(bytes(384 * 10))
    expect(progress.at(-1)).toBe(384 * 10)
  })

  it('reads ranges, short at the end of the file', async () => {
    const content = bytes(1000)
    const fake = createFakeMd7({ files: { a: content, b: bytes(768), empty: bytes(0) } })
    const { session } = await connect(fake)
    expect(await run(session.read('a', 10, 500))).toEqual(content.slice(10, 510))
    expect(await run(session.read('a', 900, 500))).toEqual(content.slice(900))
    expect(await run(session.read('a', 0, 0))).toEqual(bytes(0))
    expect(await run(session.read('b'))).toEqual(bytes(768))
    expect(await run(session.read('empty'))).toEqual(bytes(0))
    expect(await code(session.read('missing'))).toBe('not-found')
  })

  it('writes a file in chunks', async () => {
    const content = bytes(384 * 9 + 100)
    const fake = createFakeMd7()
    const { session } = await connect(fake)
    const progress: number[] = []
    await run(session.syncBegin())
    await run(
      session.writeFile('a.wav', content, fakeSha(content), {
        onProgress: (n) => progress.push(n),
      }),
    )
    await run(session.syncEnd())
    expect(fake.files.get('a.wav')).toEqual(content)
    expect(progress.at(-1)).toBe(content.length)
    expect(commands(fake)).toEqual([
      'hello',
      'syncBegin',
      'writeBegin',
      ...Array<string>(10).fill('writeChunk'),
      'writeEnd',
      'syncEnd',
    ])
  })

  it('writes an empty file', async () => {
    const fake = createFakeMd7()
    const { session } = await connect(fake)
    await run(session.syncBegin())
    await run(session.writeFile('a', bytes(0), fakeSha(bytes(0))))
    expect(fake.files.get('a')).toEqual(bytes(0))
  })

  const content = bytes(384 * 8)
  const chunk = (n: number) => (r: FakeMd7['requests'][number]) =>
    r.command === 'writeChunk' && r.data.offset === n * 384

  async function write(faults: Partial<Pick<FakeMd7, 'loseRequest' | 'loseReply'>>) {
    const fake = createFakeMd7()
    const { session } = await connect(fake)
    await run(session.syncBegin())
    Object.assign(fake, faults)
    await run(session.writeFile('a', content, fakeSha(content)))
    return { fake, written: fake.files.get('a') }
  }

  it.each([0, 3, 7])('recovers when chunk %i never arrives', async (n) => {
    expect((await write({ loseRequest: first(chunk(n)) })).written).toEqual(content)
  })

  it.each([0, 3, 7])('recovers when the reply to chunk %i is lost', async (n) => {
    expect((await write({ loseReply: first(chunk(n)) })).written).toEqual(content)
  })

  it('recovers when a whole window of replies is lost', async () => {
    const lost = new Set([0, 1, 2, 3])
    const { fake, written } = await write({
      loseReply: (r) => r.command === 'writeChunk' && lost.delete(r.data.offset / 384),
    })
    expect(written).toEqual(content)
    expect(chunkOffsets(fake).length).toBeLessThan(20)
  })

  it('recovers when several chunks never arrive', async () => {
    const lost = new Set([1, 2, 5])
    const { written } = await write({
      loseRequest: (r) => r.command === 'writeChunk' && lost.delete(r.data.offset / 384),
    })
    expect(written).toEqual(content)
  })

  it('recovers when the resend is lost too', async () => {
    expect((await write({ loseRequest: first(chunk(2), 3) })).written).toEqual(content)
  })

  it('gives up on a chunk that never arrives, and aborts the write', async () => {
    const fake = createFakeMd7()
    const { session } = await connect(fake, { retries: 1 })
    await run(session.syncBegin())
    fake.loseRequest = chunk(2)
    expect(await code(session.writeFile('a', content, fakeSha(content)))).toBe('timeout')
    expect(commands(fake).at(-1)).toBe('writeAbort')
    expect(fake.files.size).toBe(0)
  })

  it('reports a hash mismatch and leaves the card as it was', async () => {
    const fake = createFakeMd7({ files: { a: bytes(3) } })
    const { session } = await connect(fake)
    await run(session.syncBegin())
    expect(await code(session.writeFile('a', content, fakeSha(bytes(1))))).toBe('hash-mismatch')
    expect(fake.files.get('a')).toEqual(bytes(3))
  })

  it('stops when the signal aborts', async () => {
    const fake = createFakeMd7()
    const { session } = await connect(fake)
    await run(session.syncBegin())
    const abort = new AbortController()
    const options: TransferOptions = { signal: abort.signal, onProgress: () => abort.abort() }
    const done = session.writeFile('a', content, fakeSha(content), options)
    expect(await code(done)).toBe('aborted')
    expect(commands(fake).at(-1)).toBe('writeAbort')
    expect(chunkOffsets(fake).length).toBeLessThan(8)
    expect(await code(session.read('a', 0, 1, { signal: abort.signal }))).toBe('aborted')
  })
})

describe('listing', () => {
  it('follows the pages', async () => {
    const files = Object.fromEntries(Array.from({ length: 20 }, (_, i) => [`${i}.wav`, bytes(i)]))
    const fake = createFakeMd7({ files: { ...files, 'SETS/a.json': bytes(2) } })
    const { session } = await connect(fake)
    const entries: CardFile[] = await run(session.list(''))
    expect(entries).toHaveLength(21)
    expect(entries.at(-1)).toMatchObject({ kind: 'folder', name: 'SETS' })
    expect(await run(session.list('SETS'))).toEqual([
      { kind: 'file', name: 'a.json', size: 2, modified: 0 },
    ])
  })

  it('refuses a page that gets nowhere', async () => {
    const fake = createFakeMd7()
    const { session } = await connect(fake)
    fake.answer = ({ seq }) => encodeReply(seq, 'list', { total: 5, entries: [] })
    expect(await code(session.list(''))).toBe('bad-reply')
  })
})

describe('parameters and the screen', () => {
  const value = { page: 0, id: 1, value: 100 }

  it('gets, sets and dumps', async () => {
    const fake = createFakeMd7({ capabilities: 0b11111 })
    const { session } = await connect(fake)
    fake.answer = (r) => {
      if (r.command === 'paramGet') return encodeReply(r.seq, r.command, value)
      if (r.command === 'paramSet') return encodeReply(r.seq, r.command, { ...value, value: 127 })
      if (r.command === 'paramDump') {
        const { page, first: from } = r.data
        const entries = [{ id: from, value: from }]
        return encodeReply(r.seq, r.command, { page, entries, next: from < 2 ? from + 1 : 127 })
      }
      return undefined
    }
    expect(await run(session.paramGet(0, 1))).toEqual(value)
    expect((await run(session.paramSet(0, 1, 200))).value).toBe(127)
    expect((await run(session.paramDump(0))).map((e) => e.id)).toEqual([0, 1, 2])
    fake.answer = (r) => encodeReply(r.seq, 'paramDump', { page: 0, entries: [], next: 0 })
    expect(await code(session.paramDump(0))).toBe('bad-reply')
  })

  it('passes notices on as events', async () => {
    const fake = createFakeMd7()
    const { events } = await connect(fake)
    fake.notify('paramChanged', value)
    fake.notify('cardChanged', { path: 'load_info.json' })
    fake.notify('screenState', { mode: 1, page: 0, row: 2, text: 'Free Play' })
    fake.notify('syncState', { state: 'ended' })
    await vi.advanceTimersByTimeAsync(5)
    expect(events).toEqual([
      { type: 'paramChanged', ...value },
      { type: 'cardChanged', path: 'load_info.json' },
      { type: 'screenState', mode: 1, page: 0, row: 2, text: 'Free Play' },
      { type: 'syncState', state: 'ended' },
    ])
  })

  it('pings while the screen is subscribed, and stops after', async () => {
    const fake = createFakeMd7({ capabilities: 0b11000 })
    const { session } = await connect(fake)
    fake.answer = (r) =>
      r.command === 'screenSubscribe' ? encodeReply(r.seq, r.command, {}) : undefined
    await run(session.screenSubscribe({ state: true, tiles: true }))
    await vi.advanceTimersByTimeAsync(3500)
    expect(commands(fake).filter((c) => c === 'ping')).toHaveLength(3)
    await run(session.screenSubscribe({ state: false, tiles: false }))
    await vi.advanceTimersByTimeAsync(3500)
    expect(commands(fake).filter((c) => c === 'ping')).toHaveLength(3)
  })
})

describe('an edited patch', () => {
  it('goes in pieces that fit a message, and plays once whole', async () => {
    const fake = createFakeMd7({ capabilities: 128 })
    const { session } = await connect(fake)
    const text = 'v0'.padEnd(700, '1')
    await run(session.patchEdit(200, text))
    expect(
      fake.requests.flatMap((r) =>
        r.command === 'patchEdit' ? [[r.data.offset, r.data.text.length]] : [],
      ),
    ).toEqual([
      [0, 498],
      [498, 202],
    ])
    expect(fake.livePatch).toEqual({ patch: 200, text })
  })

  it('survives a lost piece and a lost reply', async () => {
    const fake = createFakeMd7({ capabilities: 128 })
    const { session } = await connect(fake)
    fake.loseRequest = first((r) => r.command === 'patchEdit')
    fake.loseReply = first((r) => r.command === 'patchEdit' && r.data.offset > 0)
    const text = 'v0'.padEnd(700, '1')
    await run(session.patchEdit(3, text))
    expect(fake.livePatch).toEqual({ patch: 3, text })
  })

  it('refuses text the wire can’t carry', async () => {
    const { session } = await connect(createFakeMd7({ capabilities: 128 }))
    expect(await code(session.patchEdit(0, 'v0é'))).toBe('bad-argument')
  })
})

describe('sync', () => {
  it('pings every second while open, so the device keeps it', async () => {
    const fake = createFakeMd7()
    const { session } = await connect(fake)
    await run(session.syncBegin())
    await vi.advanceTimersByTimeAsync(10_000)
    expect(commands(fake).filter((c) => c === 'ping').length).toBeGreaterThanOrEqual(9)
    await run(session.remove('a').catch(() => {}))
    expect(fake.syncing).toBe(true)
    await run(session.syncEnd())
    const sent = fake.requests.length
    await vi.advanceTimersByTimeAsync(5000)
    expect(fake.requests).toHaveLength(sent)
  })

  it('stops pinging once the device says the sync is gone', async () => {
    const fake = createFakeMd7()
    const { session } = await connect(fake)
    await run(session.syncBegin())
    fake.loseRequest = (r) => r.command === 'ping'
    await vi.advanceTimersByTimeAsync(8000)
    fake.loseRequest = () => false
    expect(await code(session.remove('a'))).toBe('not-syncing')
    const sent = fake.requests.length
    await vi.advanceTimersByTimeAsync(5000)
    expect(fake.requests).toHaveLength(sent)
  })

  it('reports cancelled on 0x0D until the sync is ended or restarted', async () => {
    const fake = createFakeMd7({ files: { a: bytes(1) } })
    const { session } = await connect(fake)
    await run(session.syncBegin())
    // The key press, with its notice lost: only the status tells.
    fake.cancel({ notify: false })
    expect(await code(session.remove('a'))).toBe('cancelled')
    const sent = fake.requests.length
    expect(await code(session.remove('a'))).toBe('cancelled')
    expect(await code(session.read('a'))).toBe('cancelled')
    await vi.advanceTimersByTimeAsync(3000)
    expect(fake.requests).toHaveLength(sent)
    await run(session.syncEnd())
    expect(await run(session.read('a'))).toEqual(bytes(1))
  })

  it('stops a transfer on the cancel notice', async () => {
    const fake = createFakeMd7()
    const { session, events } = await connect(fake)
    await run(session.syncBegin())
    const content = bytes(384 * 20)
    let progressed = false
    const done = session.writeFile('a', content, fakeSha(content), {
      onProgress: () => {
        if (progressed) return
        progressed = true
        fake.cancel()
      },
    })
    expect(await code(done)).toBe('cancelled')
    expect(events).toContainEqual({ type: 'syncState', state: 'cancelled' })
    expect(fake.files.size).toBe(0)
    expect(chunkOffsets(fake).length).toBeLessThan(20)
    expect(commands(fake)).not.toContain('writeAbort')
    // The device answers SYNC_END with cancelled too; ending is how the host acknowledges it.
    await run(session.syncEnd())
    await run(session.syncBegin())
    await run(session.writeFile('a', content, fakeSha(content)))
    expect(fake.files.get('a')).toEqual(content)
  })
})

describe('disconnect and close', () => {
  it('fails everything and says so when the device goes', async () => {
    const fake = createFakeMd7()
    const { session, events } = await connect(fake)
    await run(session.syncBegin())
    const one = code(session.cardInfo())
    const two = code(session.list(''))
    fake.unplug()
    expect(await Promise.all([one, two])).toEqual(['disconnected', 'disconnected'])
    expect(events).toEqual([{ type: 'disconnected' }])
    expect(await code(session.cardInfo())).toBe('disconnected')
    expect(vi.getTimerCount()).toBeLessThanOrEqual(1)
  })

  it('treats a failed send as a disconnect', async () => {
    const fake = createFakeMd7()
    const { session, events } = await connect(fake)
    fake.transport.send = () => {
      throw new Error('gone')
    }
    expect(await code(session.cardInfo())).toBe('disconnected')
    expect(events).toEqual([{ type: 'disconnected' }])
  })

  it('leaves no timers once closed', async () => {
    const fake = createFakeMd7()
    const { session, events } = await connect(fake)
    await run(session.syncBegin())
    fake.loseRequest = () => true
    const waiting = code(session.cardInfo())
    session.close()
    session.close()
    expect(await waiting).toBe('closed')
    expect(events).toEqual([])
    await vi.advanceTimersByTimeAsync(10)
    expect(vi.getTimerCount()).toBe(0)
  })
})

describe('hostile replies', () => {
  it.each([
    ['noise', () => Uint8Array.of(0xf0, 1, 2, 0xf7)],
    ['another maker', () => Uint8Array.of(0xf0, 0x7e, 0x7f, 6, 2, 0, 0, 0xf7)],
    ['a reply nobody asked for', () => encodeReply(99, 'ping', {})],
    ['a reply to another command', (seq: number) => encodeReply(seq, 'ping', {})],
    ['an unknown command', (seq: number) => encodeErrorReply(seq, 0x2f, 'unknown-command')],
    ['a truncated reply', (seq: number) => Uint8Array.of(0xf0, 0x7d, 0x4d, 0x37, 1, seq, 0xf7)],
    [
      'a bad notice',
      () => Uint8Array.from([...encodeNotice('cardChanged', { path: '' })].slice(1)),
    ],
  ])('ignores %s, counts it and asks again', async (_, hostile) => {
    const fake = createFakeMd7()
    const { session, events } = await connect(fake)
    let answered = false
    fake.answer = ({ seq }) => {
      if (answered) return undefined
      answered = true
      return hostile(seq)
    }
    expect((await run(session.cardInfo())).label).toBe('MD7')
    expect(session.ignored).toBe(1)
    expect(events).toEqual([])
  })

  it('refuses a chunk answered for another offset', async () => {
    const fake = createFakeMd7({ files: { a: bytes(10) } })
    const { session } = await connect(fake)
    await run(session.syncBegin())
    fake.answer = (r) => {
      if (r.command === 'read') {
        return encodeReply(r.seq, r.command, { offset: 7, data: bytes(1) })
      }
      return r.command === 'writeChunk' ? encodeReply(r.seq, r.command, { offset: 7 }) : undefined
    }
    expect(await code(session.read('a'))).toBe('bad-reply')
    expect(await code(session.writeFile('b', bytes(5), fakeSha(bytes(5))))).toBe('bad-reply')
  })

  it('refuses more data than was asked for', async () => {
    const fake = createFakeMd7({ files: { a: bytes(10) } })
    const { session } = await connect(fake)
    fake.answer = ({ seq }) => encodeReply(seq, 'read', { offset: 0, data: bytes(9) })
    expect(await code(session.read('a', 0, 4))).toBe('bad-reply')
  })

  it('ends a write whose chunks are always refused', async () => {
    const fake = createFakeMd7()
    const { session } = await connect(fake)
    await run(session.syncBegin())
    fake.answer = (r) =>
      r.command === 'writeChunk' ? encodeErrorReply(r.seq, 0x25, 'out-of-order') : undefined
    const content = bytes(384 * 6)
    expect(await code(session.writeFile('a', content, fakeSha(content)))).toBe('hash-mismatch')
    expect(chunkOffsets(fake).length).toBeLessThan(30)
  })
})
