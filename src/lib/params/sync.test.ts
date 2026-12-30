import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { createFakeMd7, type FakeMd7 } from '@/lib/sysex/fake-md7'
import { encodeErrorReply, encodeNotice, encodeReply } from '@/lib/sysex/protocol'
import { connectMd7 } from '@/lib/sysex/session'
import {
  PAGE_LOOPER,
  PAGE_MIDI,
  PAGE_SETTINGS,
  PAGE_SOUND,
  PAGE_VOLUMES,
  SETTINGS_PARAMS,
  SOUND_PARAMS,
} from './definitions'
import { createParamSync, type ParamSnapshot } from './sync'

const byId = (id: string) => SOUND_PARAMS.find((def) => def.id === id)!
const cutoff = byId('filterCutoff')

async function setUp(md7: FakeMd7 = createFakeMd7({ capabilities: 7 })) {
  const connecting = connectMd7(md7.transport)
  await vi.advanceTimersByTimeAsync(10)
  const session = await connecting
  let latest: ParamSnapshot = { values: new Map(), problem: null }
  const sync = createParamSync(session, [PAGE_SOUND], (snapshot) => (latest = snapshot))
  const started = sync.start()
  started.catch(() => undefined)
  await vi.advanceTimersByTimeAsync(10)
  const sets = () => md7.requests.filter((request) => request.command === 'paramSet')
  return { md7, session, sync, started, sets, latest: () => latest }
}

const run = (ms = 50) => vi.advanceTimersByTimeAsync(ms)

beforeEach(() => vi.useFakeTimers())
afterEach(() => vi.useRealTimers())

describe('parameter sync of several pages', () => {
  async function several(capabilities: number, pages = [PAGE_SETTINGS, PAGE_MIDI, PAGE_VOLUMES]) {
    const md7 = createFakeMd7({ capabilities })
    const connecting = connectMd7(md7.transport)
    await vi.advanceTimersByTimeAsync(10)
    const session = await connecting
    let latest: ParamSnapshot = { values: new Map(), problem: null }
    const sync = createParamSync(session, pages, (snapshot) => (latest = snapshot))
    const started = sync.start()
    started.catch(() => undefined)
    await vi.advanceTimersByTimeAsync(10)
    return { md7, sync, started, latest: () => latest }
  }

  it('reads, sets and follows the MIDI page and the volumes', async () => {
    const { md7, sync, latest } = await several(39)
    expect(latest().values.size).toBe(4 + 7 + 3)
    expect(latest().values.get('speakerVolume')).toBe(80)

    const channel = SETTINGS_PARAMS.find((def) => def.id === 'midiChannel')!
    sync.set(channel, 9)
    await run()
    expect(md7.params.get('midiChannel')).toBe(9)

    md7.turn('usbVolume', 35)
    md7.turn('m1Feature', 4)
    await run()
    expect(latest().values.get('usbVolume')).toBe(35)
    expect(latest().values.get('m1Feature')).toBe(4)
  })

  it('reads what older firmware has, and says that isn’t all of it', async () => {
    const { started, latest } = await several(7)
    expect(await started).toBe(false)
    expect([...latest().values.keys()].sort()).toEqual(
      'dualOut ledBrightness micGain usbAudio'.split(' '),
    )
  })

  it('reads the Drum Looper’s page, which takes two replies', async () => {
    const { started, latest, md7 } = await several(39, [PAGE_LOOPER])
    expect(await started).toBe(true)
    expect(latest().values.size).toBe(47)
    expect(latest().values.get('looperPitch7')).toBe(0)
    expect(md7.requests.filter((request) => request.command === 'paramDump')).toHaveLength(2)
  })
})

describe('parameter sync', () => {
  it('reads the page, sets a value and follows the MD-7', async () => {
    const { md7, sync, sets, latest } = await setUp()
    expect(latest().values.get('filterCutoff')).toBe(127)
    expect(latest().values.size).toBe(15)

    sync.set(cutoff, 40)
    expect(latest().values.get('filterCutoff')).toBe(40)
    await run()
    expect(md7.params.get('filterCutoff')).toBe(40)
    expect(sets()).toHaveLength(1)

    md7.turn('filterCutoff', 90)
    await run()
    expect(latest()).toMatchObject({ problem: null })
    expect(latest().values.get('filterCutoff')).toBe(90)
  })

  it('sends only the first and latest of values that arrive while one is in flight', async () => {
    const { md7, sync, sets, latest } = await setUp()
    for (const value of [10, 20, 30]) sync.set(cutoff, value)
    await run()
    expect(sets().map((request) => request.data)).toMatchObject([{ value: 10 }, { value: 30 }])
    expect(md7.params.get('filterCutoff')).toBe(30)
    expect(latest().values.get('filterCutoff')).toBe(30)
  })

  it('shows the old value, and says so, when the MD-7 keeps it', async () => {
    const { md7, sync, latest } = await setUp()
    md7.refusesParam = (name) => name === 'octave'
    sync.set(byId('octave'), 2)
    await run()
    expect(latest().values.get('octave')).toBe(0)
    expect(latest().problem).toEqual({ code: 'kept', id: 'octave', value: 0 })
    sync.set(cutoff, 1)
    expect(latest().problem).toBeNull()
  })

  it('tries again while the MD-7 is busy, then gives up and puts the value back', async () => {
    const { md7, sync, sets, latest } = await setUp()
    let refusals = 2
    md7.answer = (request) =>
      request.command === 'paramSet' && refusals-- > 0
        ? encodeErrorReply(request.seq, 0x11, 'busy')
        : undefined
    sync.set(cutoff, 40)
    await run(2000)
    expect(sets()).toHaveLength(3)
    expect(md7.params.get('filterCutoff')).toBe(40)

    refusals = Infinity
    sync.set(cutoff, 50)
    await run(10_000)
    expect(latest().values.get('filterCutoff')).toBe(40)
    expect(latest().problem).toEqual({ code: 'busy', id: 'filterCutoff' })
  })

  it('centres a bend made here when it stops, and leaves the MD-7’s own alone', async () => {
    const own = await setUp()
    own.md7.turn('bend', 50)
    await run()
    await own.sync.stop()
    expect(own.sets()).toHaveLength(0)

    const ours = await setUp()
    ours.sync.set(byId('bend'), 60)
    const stopping = ours.sync.stop()
    await run()
    await stopping
    expect(ours.md7.params.get('bend')).toBe(0)
  })

  it('drops unknown ids and pages, and clamps values out of range', async () => {
    const md7 = createFakeMd7({ capabilities: 7 })
    md7.answer = (request) =>
      request.command === 'paramDump'
        ? encodeReply(request.seq, 'paramDump', {
            page: 0,
            entries: [
              { id: 2, value: 8000 },
              { id: 6, value: -5 },
              { id: 99, value: 1 },
            ],
            next: 0x7f,
          })
        : undefined
    const { latest } = await setUp(md7)
    expect([...latest().values]).toEqual([
      ['filterCutoff', 127],
      ['filterType', 0],
    ])

    md7.inject(encodeNotice('paramChanged', { page: 0, id: 120, value: 1 }))
    md7.inject(encodeNotice('paramChanged', { page: 1, id: 2, value: 1 }))
    md7.inject(encodeNotice('paramChanged', { page: 0, id: 2, value: -8000 }))
    await run()
    expect([...latest().values]).toEqual([
      ['filterCutoff', 0],
      ['filterType', 0],
    ])
  })

  it('ignores a change to a value the MD-7 never reported', async () => {
    const md7 = createFakeMd7({ capabilities: 7 })
    md7.answer = (request) =>
      request.command === 'paramDump'
        ? encodeReply(request.seq, 'paramDump', { page: 0, entries: [], next: 0x7f })
        : undefined
    const { sync, sets } = await setUp(md7)
    sync.set(cutoff, 1)
    await run()
    expect(sets()).toHaveLength(0)
  })

  it('rejects a dump that answers another page', async () => {
    const md7 = createFakeMd7({ capabilities: 7 })
    md7.answer = (request) =>
      request.command === 'paramDump'
        ? encodeReply(request.seq, 'paramDump', { page: 1, entries: [], next: 0x7f })
        : undefined
    const { started } = await setUp(md7)
    await expect(started).rejects.toMatchObject({ code: 'bad-reply' })
  })
})
