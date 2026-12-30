/** The samples of one take, and the WAV and name it is saved with (docs/plan/recording.md §1). */
import { encodeMd7Wav, type EncodeOptions } from '@/lib/wav/write'

/** The longest take. In stereo it holds about 115 MB while recording. */
export const MAX_TAKE_SECONDS = 300

export class TakeBuffer {
  readonly sampleRate: number
  readonly #maxFrames: number
  readonly #channels: number
  readonly #chunks: Float32Array[][] = []
  #frames = 0

  constructor(channels: number, sampleRate: number, maxSeconds = MAX_TAKE_SECONDS) {
    this.sampleRate = sampleRate
    this.#channels = channels
    this.#maxFrames = Math.floor(maxSeconds * sampleRate)
  }

  get frames(): number {
    return this.#frames
  }

  get seconds(): number {
    return this.#frames / this.sampleRate
  }

  get full(): boolean {
    return this.#frames >= this.#maxFrames
  }

  /** Adds a chunk, one array per channel, dropping what goes past the longest take. */
  append(chunk: readonly Float32Array[]) {
    const room = this.#maxFrames - this.#frames
    const kept = chunk.map((channel) =>
      channel.length > room ? channel.subarray(0, room) : channel,
    )
    this.#chunks.push(kept)
    this.#frames += kept[0].length
  }

  /** The take as an MD-7 WAV, which the import stores as it is. */
  toWav(options?: EncodeOptions): Uint8Array {
    const channels = Array.from({ length: this.#channels }, (_, index) => {
      const joined = new Float32Array(this.#frames)
      let offset = 0
      for (const chunk of this.#chunks) {
        joined.set(chunk[index], offset)
        offset += chunk[index].length
      }
      return joined
    })
    return encodeMd7Wav(channels, this.sampleRate, options)
  }
}

/** The first of `name(1)`, `name(2)` and so on that `taken` doesn't hold, ignoring case. */
export function nextTakeName(taken: Iterable<string>, name: (number: number) => string): string {
  const used = new Set([...taken].map((other) => other.toLowerCase()))
  let number = 1
  while (used.has(name(number).toLowerCase())) number++
  return name(number)
}
