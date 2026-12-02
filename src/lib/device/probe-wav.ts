import type { CardStore } from '@/lib/card/card-store'
import { readWavInfo } from '@/lib/wav/read'
import type { WavInfo } from '@/lib/wav/types'

/** First read; enough for almost every header. */
const FIRST_READ_BYTES = 64 * 1024
/** Headers bigger than this (huge metadata chunks) are treated as unreadable. */
const MAX_HEADER_BYTES = 4 * 1024 * 1024

/**
 * Reads a WAV header from the card with range reads, growing the read while `readWavInfo` asks
 * for more. Returns `null` for a file that isn't a readable WAV. Card errors are thrown.
 */
export async function probeWav(
  store: CardStore,
  path: string,
  fileSize?: number,
): Promise<WavInfo | null> {
  let length = FIRST_READ_BYTES
  for (;;) {
    const bytes = await store.readRange(path, 0, length)
    // A short read means we have the whole file.
    const size = fileSize ?? (bytes.length < length ? bytes.length : undefined)
    const result = readWavInfo(bytes, size)
    if (result.status === 'ok') return result.info
    if (result.status === 'invalid' || bytes.length < length) return null
    length = Math.max(result.bytes, length * 2)
    if (length > MAX_HEADER_BYTES) return null
  }
}
