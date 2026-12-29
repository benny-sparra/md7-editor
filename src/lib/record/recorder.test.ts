import { beforeEach, describe, expect, it, vi } from 'vitest'

import { readWavInfo } from '@/lib/wav/read'
import { RecordError } from './inputs'
import { Recorder, type FinishedTake } from './recorder'
import { MAX_TAKE_SECONDS } from './take'
import { FakeInputs } from './test/fake-inputs'

let inputs: FakeInputs
let takes: FinishedTake[]
let recorder: Recorder

beforeEach(() => {
  inputs = new FakeInputs()
  takes = []
  recorder = new Recorder(inputs, (take) => takes.push(take))
})

const info = (take: FinishedTake | undefined) => {
  const header = readWavInfo(take!.wav, take!.wav.length)
  if (header.status !== 'ok') throw new Error('unreadable')
  return header.info
}

describe('Recorder', () => {
  it('meters the input before a take, and records nothing until told', async () => {
    await recorder.open(null)
    expect(recorder.getState()).toMatchObject({
      status: 'ready',
      inputId: 'default',
      inputChannels: 2,
      inputs: inputs.devices,
    })
    inputs.hear(0.1, 0.5)
    expect(recorder.levels()).toHaveLength(2)
    expect(recorder.levels()[0]).toBeCloseTo(-6.02, 2)
    expect(takes).toEqual([])
    expect(recorder.getState().seconds).toBe(0)
  })

  it('records a take, its last samples included, and lets the input go', async () => {
    await recorder.open(null)
    inputs.hear(1)
    recorder.start()
    inputs.hear(2.5)
    expect(recorder.getState()).toMatchObject({ status: 'recording', seconds: 2 })
    inputs.tail = [new Float32Array(100), new Float32Array(100)]
    await recorder.stop()

    expect(takes).toHaveLength(1)
    expect(takes[0].ended).toBe('stopped')
    expect(info(takes[0])).toMatchObject({ channels: 2, sampleRate: 48_000, frames: 120_100 })
    expect(recorder.getState()).toMatchObject({ status: 'off', error: null })
    expect(inputs.on).toBe(0)
  })

  it('records one side of a stereo input in mono', async () => {
    await recorder.open(null)
    recorder.setChannels('right')
    recorder.start()
    // Neither the choice nor the input changes under a take.
    recorder.setChannels('both')
    await recorder.open('interface')
    inputs.hearChunk([1, 1], [0.25, 0.25])
    expect(recorder.levels()).toHaveLength(1)
    expect(recorder.getState().clipped).toBe(false)
    await recorder.stop()
    expect(inputs.asked).toEqual([null])
    expect(info(takes[0]).channels).toBe(1)
    const samples = new DataView(takes[0].wav.buffer)
    expect(samples.getInt16(44, true) / 32_767).toBeCloseTo(0.25, 3)
  })

  it('changes input, letting the old one go', async () => {
    await recorder.open(null)
    await recorder.open('interface')
    expect(recorder.getState().inputId).toBe('interface')
    expect(inputs.on).toBe(1)
  })

  it('warns of clipping until it’s over, or to the end of a take', async () => {
    await recorder.open(null)
    inputs.hear(0.1, 1)
    expect(recorder.getState().clipped).toBe(true)
    inputs.hear(1.5, 0.1)
    expect(recorder.getState().clipped).toBe(true)
    inputs.hear(1, 0.1)
    expect(recorder.getState().clipped).toBe(false)

    recorder.start()
    inputs.hear(0.1, 1)
    inputs.hear(5, 0.1)
    expect(recorder.getState().clipped).toBe(true)
  })

  it('stops at the longest take and keeps it', async () => {
    inputs.sampleRate = 100
    await recorder.open(null)
    recorder.start()
    inputs.hear(MAX_TAKE_SECONDS + 20)
    expect(takes).toHaveLength(1)
    expect(takes[0].ended).toBe('limit')
    expect(info(takes[0]).frames).toBe(MAX_TAKE_SECONDS * 100)
    expect(inputs.on).toBe(0)
  })

  it.each([
    ['ends', () => inputs.end()],
    ['leaves the device list', () => inputs.unplug('interface')],
  ])('keeps what was recorded when the input %s part-way', async (_how, unplug) => {
    await recorder.open('interface')
    recorder.start()
    inputs.hear(1)
    unplug()
    await vi.waitFor(() => expect(takes).toHaveLength(1))
    expect(takes[0].ended).toBe('disconnected')
    expect(info(takes[0]).frames).toBe(48_000)
    expect(inputs.on).toBe(0)
  })

  it('carries on when another input is unplugged', async () => {
    await recorder.open('default')
    recorder.start()
    inputs.unplug('interface')
    await vi.waitFor(() => expect(recorder.getState().inputs).toHaveLength(1))
    expect(recorder.getState().status).toBe('recording')
  })

  it('says so when the input goes before a take, or a take is empty', async () => {
    await recorder.open(null)
    inputs.end()
    expect(recorder.getState()).toMatchObject({ status: 'off', error: 'disconnected' })
    await recorder.open(null)
    recorder.start()
    await recorder.stop()
    expect(recorder.getState()).toMatchObject({ status: 'off', error: 'empty' })
    expect(takes).toEqual([])
    expect(inputs.on).toBe(0)
  })

  it('gives the reason an input can’t be opened, and can try again', async () => {
    inputs.failWith = new RecordError('dismissed')
    await recorder.open(null)
    expect(recorder.getState()).toMatchObject({ status: 'off', error: 'dismissed' })
    inputs.failWith = new Error('what')
    await recorder.open(null)
    expect(recorder.getState().error).toBe('failed')
    await recorder.open(null)
    expect(recorder.getState()).toMatchObject({ status: 'ready', error: null })
  })

  it('lets go of an input that is allowed only after it was closed', async () => {
    let allow = () => {}
    inputs.gate = new Promise((resolve) => (allow = resolve))
    const opening = recorder.open(null)
    recorder.close()
    allow()
    await opening
    expect(inputs.on).toBe(0)
    expect(recorder.getState().status).toBe('off')
  })

  it('forgets an unfinished take when closed', async () => {
    await recorder.open(null)
    recorder.start()
    inputs.hear(1)
    recorder.close()
    expect(takes).toEqual([])
    expect(inputs.on).toBe(0)
    expect(recorder.getState()).toMatchObject({ status: 'off', seconds: 0 })
  })
})
