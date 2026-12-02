/**
 * Reads a WAV header from the first part of a file. Card adapters read a range (64 KB to start
 * with) and call again with more bytes when the result is `need-more`.
 *
 * Chunks are walked the way both device parsers do (ref 06 §4): RIFF/WAVE, then chunks padded to
 * an even size, with unknown chunks skipped.
 */
import { WAV_FORMAT, type WavInfo } from '@/lib/wav/types'

export type ReadWavResult =
  | { status: 'ok'; info: WavInfo }
  /** `bytes` is how many bytes from the start of the file are needed to get further. */
  | { status: 'need-more'; bytes: number }
  | { status: 'invalid' }

const RIFF_HEADER_BYTES = 12
const CHUNK_HEADER_BYTES = 8
const FMT_MIN_BYTES = 16
/** `cbSize` + valid bits + channel mask + the sub-format GUID's leading tag. */
const FMT_EXTENSIBLE_TAG_OFFSET = 24
const FMT_EXTENSIBLE_MIN_BYTES = FMT_EXTENSIBLE_TAG_OFFSET + 2

const ascii = (bytes: Uint8Array, offset: number) =>
  String.fromCharCode(bytes[offset], bytes[offset + 1], bytes[offset + 2], bytes[offset + 3])

interface Format {
  formatTag: number
  extensible: boolean
  channels: number
  sampleRate: number
  bitsPerSample: number
}

function readFormat(view: DataView, offset: number, size: number): Format | null {
  if (size < FMT_MIN_BYTES) return null
  const tag = view.getUint16(offset, true)
  const extensible = tag === WAV_FORMAT.extensible
  const formatTag =
    extensible && size >= FMT_EXTENSIBLE_MIN_BYTES
      ? view.getUint16(offset + FMT_EXTENSIBLE_TAG_OFFSET, true)
      : tag
  return {
    formatTag,
    extensible,
    channels: view.getUint16(offset + 2, true),
    sampleRate: view.getUint32(offset + 4, true),
    bitsPerSample: view.getUint16(offset + 14, true),
  }
}

/**
 * Parses the header of a WAV file.
 *
 * @param bytes the file, or its first part
 * @param fileSize the whole file's size, if known. It bounds the chunk walk; without it the RIFF
 *   size does, so a complete file with no `fmt ` or `data` chunk is `invalid`, not `need-more`.
 */
export function readWavInfo(bytes: Uint8Array, fileSize?: number): ReadWavResult {
  if (bytes.length < RIFF_HEADER_BYTES) {
    return fileSize !== undefined && fileSize < RIFF_HEADER_BYTES
      ? { status: 'invalid' }
      : { status: 'need-more', bytes: RIFF_HEADER_BYTES }
  }
  if (ascii(bytes, 0) !== 'RIFF' || ascii(bytes, 8) !== 'WAVE') return { status: 'invalid' }

  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  // Writers that stream (some recorders) leave the RIFF size at 0 until they finish.
  const riffSize = view.getUint32(4, true)
  const end = fileSize ?? (riffSize >= 4 ? CHUNK_HEADER_BYTES + riffSize : Infinity)

  let format: Format | null = null
  let data: { offset: number; bytes: number } | null = null
  let fmtBeforeData = false
  let offset = RIFF_HEADER_BYTES

  while (format === null || data === null) {
    if (offset + CHUNK_HEADER_BYTES > end) return { status: 'invalid' }
    if (offset + CHUNK_HEADER_BYTES > bytes.length) {
      return { status: 'need-more', bytes: offset + CHUNK_HEADER_BYTES }
    }
    const id = ascii(bytes, offset)
    const size = view.getUint32(offset + 4, true)
    const body = offset + CHUNK_HEADER_BYTES

    if (id === 'fmt ' && format === null) {
      if (body + size > bytes.length) return { status: 'need-more', bytes: body + size }
      format = readFormat(view, body, size)
      if (format === null) return { status: 'invalid' }
      fmtBeforeData = data === null
    } else if (id === 'data' && data === null) {
      data = { offset: body, bytes: size }
    }
    // Chunks are word aligned: an odd-sized chunk is followed by a pad byte.
    offset = body + size + (size & 1)
  }

  const bytesPerFrame = format.channels * Math.ceil(format.bitsPerSample / 8)
  return {
    status: 'ok',
    info: {
      formatTag: format.formatTag,
      extensible: format.extensible,
      bitsPerSample: format.bitsPerSample,
      channels: format.channels,
      sampleRate: format.sampleRate,
      frames: bytesPerFrame > 0 ? Math.floor(data.bytes / bytesPerFrame) : 0,
      dataOffset: data.offset,
      dataBytes: data.bytes,
      fmtBeforeData,
    },
  }
}
