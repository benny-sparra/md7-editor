/**
 * Decodes AIFF and AIFF-C, which Chromium's `decodeAudioData` can't, so sample packs in AIFF
 * import like any other file. Uncompressed audio only: big-endian PCM (`NONE`, `twos`, `in24`,
 * `in32`), little-endian PCM (`sowt`) and IEEE float (`fl32`, `fl64`).
 *
 * Chunks are big-endian and padded to an even size. Unknown chunks are skipped.
 */

export type DecodeAiffResult =
  | { status: 'ok'; sampleRate: number; channels: Float32Array[] }
  /** Not an AIFF file, or one too damaged to read. */
  | { status: 'invalid' }
  /** A compression type this decoder doesn't read, such as µ-law. */
  | { status: 'unsupported' }

const FORM_HEADER_BYTES = 12
const CHUNK_HEADER_BYTES = 8
const COMM_BYTES = 18
/** `offset` and `blockSize` lead the `SSND` chunk's body. */
const SSND_HEADER_BYTES = 8

type Encoding = { kind: 'int'; littleEndian: boolean } | { kind: 'float' }

/** AIFF-C compression types that are plain samples. */
const ENCODINGS: Record<string, Encoding> = {
  NONE: { kind: 'int', littleEndian: false },
  twos: { kind: 'int', littleEndian: false },
  in24: { kind: 'int', littleEndian: false },
  in32: { kind: 'int', littleEndian: false },
  sowt: { kind: 'int', littleEndian: true },
  fl32: { kind: 'float' },
  FL32: { kind: 'float' },
  fl64: { kind: 'float' },
  FL64: { kind: 'float' },
}

const ascii = (bytes: Uint8Array, offset: number) =>
  String.fromCharCode(bytes[offset], bytes[offset + 1], bytes[offset + 2], bytes[offset + 3])

/** True when `bytes` starts like an AIFF or AIFF-C file. */
export const isAiff = (bytes: Uint8Array) =>
  bytes.length >= FORM_HEADER_BYTES &&
  ascii(bytes, 0) === 'FORM' &&
  (ascii(bytes, 8) === 'AIFF' || ascii(bytes, 8) === 'AIFC')

/** The 80-bit IEEE 754 extended float AIFF stores its sample rate in. */
export function readExtended(view: DataView, offset: number): number {
  const exponent = view.getUint16(offset) & 0x7fff
  const mantissa = view.getUint32(offset + 2) * 2 ** 32 + view.getUint32(offset + 6)
  if (exponent === 0x7fff) return NaN
  return mantissa * 2 ** (exponent - 16_383 - 63)
}

/** Reads one sample of `size` bytes as a value in [-1, 1). */
function sampleReader(view: DataView, size: number, encoding: Encoding) {
  if (encoding.kind === 'float') {
    return size === 4
      ? (offset: number) => view.getFloat32(offset)
      : (offset: number) => view.getFloat64(offset)
  }
  const little = encoding.littleEndian
  // Samples are left-justified in their bytes, so full scale is the container's.
  const scale = 2 ** (size * 8 - 1)
  switch (size) {
    case 1:
      return (offset: number) => view.getInt8(offset) / scale
    case 2:
      return (offset: number) => view.getInt16(offset, little) / scale
    case 3:
      return little
        ? (offset: number) =>
            ((view.getInt8(offset + 2) << 16) |
              (view.getUint8(offset + 1) << 8) |
              view.getUint8(offset)) /
            scale
        : (offset: number) =>
            ((view.getInt8(offset) << 16) |
              (view.getUint8(offset + 1) << 8) |
              view.getUint8(offset + 2)) /
            scale
    default:
      return (offset: number) => view.getInt32(offset, little) / scale
  }
}

interface Common {
  channels: number
  frames: number
  bitsPerSample: number
  sampleRate: number
  encoding: Encoding | null
}

function readCommon(
  bytes: Uint8Array,
  view: DataView,
  offset: number,
  size: number,
  aifc: boolean,
) {
  if (size < COMM_BYTES || (aifc && size < COMM_BYTES + 4)) return null
  const compression = aifc ? ascii(bytes, offset + COMM_BYTES) : 'NONE'
  return {
    channels: view.getUint16(offset),
    frames: view.getUint32(offset + 2),
    bitsPerSample: view.getUint16(offset + 6),
    sampleRate: Math.round(readExtended(view, offset + 8)),
    encoding: ENCODINGS[compression] ?? null,
  } satisfies Common
}

/** Decodes a whole AIFF or AIFF-C file to float samples, one array per channel. */
export function decodeAiff(bytes: Uint8Array): DecodeAiffResult {
  if (!isAiff(bytes)) return { status: 'invalid' }
  const aifc = ascii(bytes, 8) === 'AIFC'
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)

  let common: Common | null = null
  let sound: { offset: number; end: number } | null = null
  let offset = FORM_HEADER_BYTES
  while (offset + CHUNK_HEADER_BYTES <= bytes.length && (common === null || sound === null)) {
    const id = ascii(bytes, offset)
    const size = view.getUint32(offset + 4)
    const body = offset + CHUNK_HEADER_BYTES
    // A truncated file keeps what it has of its last chunk.
    const end = Math.min(body + size, bytes.length)
    if (id === 'COMM' && common === null) {
      common = readCommon(bytes, view, body, end - body, aifc)
      if (common === null) return { status: 'invalid' }
    } else if (id === 'SSND' && sound === null) {
      if (end - body < SSND_HEADER_BYTES) return { status: 'invalid' }
      sound = { offset: body + SSND_HEADER_BYTES + view.getUint32(body), end }
    }
    offset = body + size + (size & 1)
  }

  if (common === null) return { status: 'invalid' }
  const { channels, bitsPerSample, sampleRate, encoding } = common
  if (encoding === null) return { status: 'unsupported' }
  if (channels === 0 || !(sampleRate > 0)) return { status: 'invalid' }
  const bytesPerSample =
    encoding.kind === 'float' ? (bitsPerSample === 64 ? 8 : 4) : Math.ceil(bitsPerSample / 8)
  if (bytesPerSample < 1 || bytesPerSample > 8) return { status: 'invalid' }
  if (encoding.kind === 'int' && bytesPerSample > 4) return { status: 'unsupported' }

  const available = sound === null ? 0 : Math.max(0, sound.end - sound.offset)
  const frames = Math.min(common.frames, Math.floor(available / (bytesPerSample * channels)))
  const read = sampleReader(view, bytesPerSample, encoding)
  const output = Array.from({ length: channels }, () => new Float32Array(frames))
  let at = sound?.offset ?? 0
  for (let frame = 0; frame < frames; frame++) {
    for (let channel = 0; channel < channels; channel++) {
      output[channel][frame] = read(at)
      at += bytesPerSample
    }
  }
  return { status: 'ok', sampleRate, channels: output }
}
