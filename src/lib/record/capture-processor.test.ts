import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

interface Processor {
  port: { onmessage: (() => void) | null; postMessage: ReturnType<typeof vi.fn> }
  process: (inputs: Float32Array[][]) => boolean
}
type ProcessorClass = new (options: { processorOptions: { channels: number } }) => Processor

let CaptureProcessor: ProcessorClass

// The file runs in the audio thread's own global scope, so this stands in for that.
beforeEach(async () => {
  vi.resetModules()
  vi.stubGlobal(
    'AudioWorkletProcessor',
    class {
      port = { onmessage: null, postMessage: vi.fn() }
    },
  )
  vi.stubGlobal('registerProcessor', (_name: string, made: ProcessorClass) => {
    CaptureProcessor = made
  })
  const file = './capture-processor.js'
  await import(/* @vite-ignore */ file)
})
afterEach(() => vi.unstubAllGlobals())

const block = (value: number) => new Float32Array(128).fill(value)
const make = (channels: number) => new CaptureProcessor({ processorOptions: { channels } })
const posted = (processor: Processor) =>
  processor.port.postMessage.mock.calls.map(
    ([message]) => message as { type: string; channels?: Float32Array[] },
  )

describe('the capture worklet', () => {
  it('posts a chunk of every channel each 1024 samples, in order', () => {
    const processor = make(2)
    for (let index = 0; index < 16; index++) {
      expect(processor.process([[block(index), block(-index)]])).toBe(true)
    }
    const chunks = posted(processor)
    expect(chunks.map(({ channels }) => channels!.map(({ length }) => length))).toEqual([
      [1024, 1024],
      [1024, 1024],
    ])
    expect(chunks[0].channels![0][129]).toBe(1)
    expect(chunks[1].channels![1][0]).toBe(-8)
  })

  it('hands over what is left when a take stops, then says that was all', () => {
    const processor = make(1)
    processor.process([[block(0.5)]])
    processor.port.onmessage?.()
    const [chunk, done] = posted(processor)
    expect(chunk.channels![0]).toEqual(block(0.5))
    expect(done).toEqual({ type: 'flushed' })
    // With nothing left there's only the answer.
    processor.port.onmessage?.()
    expect(posted(processor).slice(2)).toEqual([{ type: 'flushed' }])
  })

  it('keeps time in silence while the input gives nothing', () => {
    const processor = make(2)
    processor.process([[]])
    processor.port.onmessage?.()
    expect(posted(processor)[0].channels).toEqual([block(0), block(0)])
  })
})
