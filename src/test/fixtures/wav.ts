/**
 * Builds WAV files of any shape for tests, including the malformed and unsupported variants the
 * MD-7 rejects (docs/reference/06-board-c-storage-sd-nvs.md §4). Generated in code so the repo
 * holds no binary fixtures.
 *
 * Imports are relative, not `@/`, because Playwright also loads this file and does not resolve the
 * Vite alias.
 */

export interface WavFixtureOptions {
  /** RIFF format tag. Default 1 (PCM); 3 is IEEE float. */
  formatTag?: number
  bitsPerSample?: number
  channels?: number
  sampleRate?: number
  frames?: number
  /** Write a `WAVE_FORMAT_EXTENSIBLE` header with `formatTag` as the sub-format. */
  extensible?: boolean
  /** Put the `data` chunk before `fmt ` (the AMY loader rejects this). */
  fmtAfterData?: boolean
  /** Add an odd-sized `LIST` chunk (with its pad byte) before `data`. */
  oddChunk?: boolean
  /** Write a `data` chunk with no samples. */
  emptyData?: boolean
  /** Sine frequency in Hz, or 0 for silence. Default 440. */
  frequency?: number
  /** Audio to write instead of the sine, one array per channel, in [-1, 1]. Sets `frames`. */
  samples?: Float32Array[]
  /** Chunks to write after `data`, as they are, such as `acidChunk`'s. */
  chunks?: { id: string; bytes: ArrayLike<number> }[]
}

const SUBFORMAT_GUID_TAIL = [
  0x00, 0x00, 0x00, 0x00, 0x10, 0x00, 0x80, 0x00, 0x00, 0xaa, 0x00, 0x38, 0x9b, 0x71,
]

class ByteWriter {
  #bytes = new Uint8Array(64)
  #length = 0

  get length() {
    return this.#length
  }

  ascii(text: string) {
    for (const char of text) this.u8(char.charCodeAt(0))
  }

  u8(value: number) {
    this.append([value & 0xff])
  }

  u16(value: number) {
    this.u8(value)
    this.u8(value >> 8)
  }

  u32(value: number) {
    this.u16(value & 0xffff)
    this.u16(value >>> 16)
  }

  append(values: ArrayLike<number>) {
    const end = this.#length + values.length
    if (end > this.#bytes.length) {
      const larger = new Uint8Array(Math.max(end, this.#bytes.length * 2))
      larger.set(this.#bytes)
      this.#bytes = larger
    }
    this.#bytes.set(values, this.#length)
    this.#length = end
  }

  toBytes() {
    return this.#bytes.slice(0, this.#length)
  }
}

function encodeSamples(options: Required<WavFixtureOptions>): Uint8Array {
  const { bitsPerSample, channels, sampleRate, frames, formatTag, frequency, samples } = options
  const bytesPerSample = bitsPerSample / 8
  const out = new Uint8Array(frames * channels * bytesPerSample)
  const view = new DataView(out.buffer)
  let offset = 0
  for (let frame = 0; frame < frames; frame++) {
    const sine =
      frequency === 0 ? 0 : 0.5 * Math.sin((2 * Math.PI * frequency * frame) / sampleRate)
    for (let channel = 0; channel < channels; channel++) {
      const value = samples.length > 0 ? (samples[channel] ?? samples[0])[frame] : sine
      if (formatTag === 3) view.setFloat32(offset, value, true)
      else if (bitsPerSample === 8) view.setUint8(offset, Math.round(128 + value * 127))
      else if (bitsPerSample === 16) view.setInt16(offset, Math.round(value * 32767), true)
      else if (bitsPerSample === 24) {
        const sample = Math.round(value * 8_388_607)
        view.setUint8(offset, sample & 0xff)
        view.setUint8(offset + 1, (sample >> 8) & 0xff)
        view.setUint8(offset + 2, (sample >> 16) & 0xff)
      } else if (bitsPerSample === 32)
        view.setInt32(offset, Math.round(value * 2_147_483_647), true)
      offset += bytesPerSample
    }
  }
  return out
}

/** A complete WAV file. Defaults: 16-bit PCM, mono, 48 kHz, 480 frames of a 440 Hz sine. */
export function makeWav(options: WavFixtureOptions = {}): Uint8Array {
  const resolved: Required<WavFixtureOptions> = {
    formatTag: 1,
    bitsPerSample: 16,
    channels: 1,
    sampleRate: 48_000,
    frames: 480,
    extensible: false,
    fmtAfterData: false,
    oddChunk: false,
    emptyData: false,
    frequency: 440,
    samples: [],
    chunks: [],
    ...options,
  }
  if (resolved.samples.length > 0) {
    resolved.channels = options.channels ?? resolved.samples.length
    resolved.frames = resolved.samples[0].length
  }
  const { formatTag, bitsPerSample, channels, sampleRate, extensible } = resolved
  const blockAlign = (channels * bitsPerSample) / 8

  const fmt = new ByteWriter()
  fmt.ascii('fmt ')
  const fmtSize = extensible ? 40 : formatTag === 1 ? 16 : 18
  fmt.u32(fmtSize)
  fmt.u16(extensible ? 0xfffe : formatTag)
  fmt.u16(channels)
  fmt.u32(sampleRate)
  fmt.u32(sampleRate * blockAlign)
  fmt.u16(blockAlign)
  fmt.u16(bitsPerSample)
  if (extensible) {
    fmt.u16(22) // cbSize
    fmt.u16(bitsPerSample) // valid bits
    fmt.u32(channels === 1 ? 0x4 : 0x3) // speaker mask: centre, or front left + right
    fmt.u16(formatTag)
    fmt.append(SUBFORMAT_GUID_TAIL)
  } else if (fmtSize === 18) {
    fmt.u16(0) // cbSize
  }

  const samples = resolved.emptyData ? new Uint8Array(0) : encodeSamples(resolved)
  const data = new ByteWriter()
  data.ascii('data')
  data.u32(samples.length)
  data.append(samples)
  if (samples.length % 2 === 1) data.u8(0)

  const list = new ByteWriter()
  if (resolved.oddChunk) {
    list.ascii('LIST')
    list.u32(5)
    list.ascii('INFOx')
    list.u8(0) // pad byte for the odd size
  }

  const body = new ByteWriter()
  body.ascii('WAVE')
  const chunks = resolved.fmtAfterData ? [list, data, fmt] : [fmt, list, data]
  for (const chunk of chunks) body.append(chunk.toBytes())
  for (const { id, bytes } of resolved.chunks) {
    body.ascii(id)
    body.u32(bytes.length)
    body.append(bytes)
    if (bytes.length % 2 === 1) body.u8(0)
  }

  const file = new ByteWriter()
  file.ascii('RIFF')
  file.u32(body.length)
  file.append(body.toBytes())
  return file.toBytes()
}

/** The canonical MD-7 form: 44-byte header, PCM, 16-bit (ref 06 §4). */
export function md7Wav(frames: number, channels = 1, sampleRate = 48_000): Uint8Array {
  return makeWav({ frames, channels, sampleRate })
}

/** An MD-7 WAV holding `samples`, one array per channel. */
export function audioWav(samples: Float32Array[], sampleRate = 48_000): Uint8Array {
  return makeWav({ samples, sampleRate })
}

interface AcidOptions {
  bpm?: number
  beats?: number
  /** A MIDI note. Its "set" flag goes with it. */
  root?: number
  oneShot?: boolean
  /** Flags to write instead of the ones the other options give. */
  flags?: number
}

/** The 24-byte `acid` chunk loop packs carry. */
export function acidChunk({ bpm = 120, beats = 4, root, oneShot, flags }: AcidOptions = {}) {
  const view = new DataView(new ArrayBuffer(24))
  view.setUint32(0, flags ?? (oneShot ? 1 : 0) | (root === undefined ? 0 : 2), true)
  view.setUint16(4, root ?? 60, true)
  view.setUint32(12, beats, true)
  view.setUint16(16, 4, true)
  view.setUint16(18, 4, true)
  view.setFloat32(20, bpm, true)
  return { id: 'acid', bytes: new Uint8Array(view.buffer) }
}

/** A `smpl` chunk with no loops, giving only the MIDI unity note. */
export function smplChunk(note: number) {
  const view = new DataView(new ArrayBuffer(36))
  view.setUint32(12, note, true)
  return { id: 'smpl', bytes: new Uint8Array(view.buffer) }
}
