/**
 * Builds AIFF and AIFF-C files for tests, with any extra chunks, such as Apple Loops' `basc`.
 *
 * Imports are relative, not `@/`, because Playwright also loads this file.
 */

interface AiffOptions {
  samples: Float32Array[]
  sampleRate?: number
  bitsPerSample?: number
  /** Write AIFF-C with this compression type. Plain AIFF without it. */
  compression?: string
  /** Bytes the `SSND` chunk skips before the first sample. */
  ssndOffset?: number
  /** Put an odd-sized chunk (with its pad byte) before `COMM`. */
  oddChunk?: boolean
  /** Frames `COMM` claims, if not the real count. */
  claimedFrames?: number
  /** Chunks to write after the audio, as they are. */
  chunks?: ExtraChunk[]
}

interface ExtraChunk {
  id: string
  bytes: ArrayLike<number>
}

interface BascOptions {
  beats: number
  /** A MIDI note; 0 and 65535 have both been seen for "not set". */
  root?: number
  /** 1 minor, 2 major, 3 neither, 4 both. */
  scale?: number
  /** 1 for a loop, 2 for a one-shot. */
  kind?: number
}

const text = (value: string) => Array.from(value, (char) => char.charCodeAt(0))
const u16 = (value: number) => [(value >> 8) & 0xff, value & 0xff]
const u32 = (value: number) => [...u16(value >>> 16), ...u16(value & 0xffff)]

/** An integer sample rate as an 80-bit extended float. */
function extended(rate: number) {
  const exponent = Math.floor(Math.log2(rate))
  return [...u16(16_383 + exponent), ...u32(rate * 2 ** (31 - exponent)), ...u32(0)]
}

function chunk(id: string, body: number[]) {
  return [...text(id), ...u32(body.length), ...body, ...(body.length & 1 ? [0] : [])]
}

function sampleBytes(value: number, bits: number, compression: string): number[] {
  const view = new DataView(new ArrayBuffer(8))
  if (compression === 'fl32') {
    view.setFloat32(0, value)
    return [...new Uint8Array(view.buffer, 0, 4)]
  }
  if (compression === 'fl64') {
    view.setFloat64(0, value)
    return [...new Uint8Array(view.buffer, 0, 8)]
  }
  const size = Math.ceil(bits / 8)
  const int = Math.max(
    -(2 ** (size * 8 - 1)),
    Math.min(2 ** (size * 8 - 1) - 1, value * 2 ** (size * 8 - 1)),
  )
  const big = Array.from({ length: size }, (_, index) => (int >> ((size - 1 - index) * 8)) & 0xff)
  return compression === 'sowt' ? big.toReversed() : big
}

export function makeAiff(options: AiffOptions): Uint8Array {
  const { samples, sampleRate = 44_100, bitsPerSample = 16, compression, ssndOffset = 0 } = options
  const frames = samples[0]?.length ?? 0
  const comm = [
    ...u16(samples.length),
    ...u32(options.claimedFrames ?? frames),
    ...u16(bitsPerSample),
    ...extended(sampleRate),
    ...(compression === undefined ? [] : [...text(compression), 0]),
  ]
  const audio: number[] = []
  for (let frame = 0; frame < frames; frame++) {
    for (const channel of samples) {
      audio.push(...sampleBytes(channel[frame], bitsPerSample, compression ?? 'NONE'))
    }
  }
  const ssnd = [
    ...u32(ssndOffset),
    ...u32(0),
    ...Array.from({ length: ssndOffset }, () => 0),
    ...audio,
  ]
  const body = [
    ...text(compression === undefined ? 'AIFF' : 'AIFC'),
    ...(options.oddChunk ? [...chunk('NAME', text('kick')), ...chunk('ANNO', text('odd'))] : []),
    ...chunk('COMM', comm),
    ...chunk('SSND', ssnd),
    ...(options.chunks ?? []).flatMap(({ id, bytes }) => chunk(id, Array.from(bytes))),
  ]
  return Uint8Array.from([...text('FORM'), ...u32(body.length), ...body])
}

/** The 84-byte `basc` chunk of an Apple Loop. */
export function bascChunk({ beats, root = 0, scale = 3, kind = 1 }: BascOptions): ExtraChunk {
  const bytes = [...u32(1), ...u32(beats), ...[root, scale, 4, 4, kind].flatMap(u16)]
  return { id: 'basc', bytes: [...bytes, ...Array.from({ length: 84 - bytes.length }, () => 0)] }
}
