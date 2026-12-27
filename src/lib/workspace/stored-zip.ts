/**
 * Zips whose entries are stored rather than compressed, written and read one entry at a time
 * (docs/plan/workspace-backup.md §3), so a backup bigger than memory works both ways. `fflate`
 * writes them, but its reader needs the whole file, so this reads the directory at the file's end
 * and slices each entry out. Large files use zip64, as `fflate` writes it.
 *
 * What it reads is untrusted. Nothing is ever inflated, and every offset is checked against the
 * file before it's used.
 */
import { Zip, ZipPassThrough } from 'fflate'

import { safePath } from '@/lib/sets/read-set-zip'
import { BACKUP_LIMITS, BackupError, type BackupLimits } from './backup-errors'

/** How much of a zip to gather in memory before handing it to the browser. */
const PART_BYTES = 8 * 1024 ** 2

/** Gathers a zip in `Blob`s, which the browser can keep on disk, so little of it is in memory. */
export class StoredZipWriter {
  readonly #parts: Blob[] = []
  #chunks: Uint8Array<ArrayBuffer>[] = []
  #waiting = 0
  readonly #zip = new Zip((error, chunk) => {
    if (error) throw error
    this.#chunks.push(chunk)
    this.#waiting += chunk.byteLength
  })

  #settle() {
    this.#parts.push(new Blob(this.#chunks))
    this.#chunks = []
    this.#waiting = 0
  }

  add(path: string, bytes: Uint8Array) {
    const entry = new ZipPassThrough(path)
    this.#zip.add(entry)
    entry.push(bytes, true)
    if (this.#waiting >= PART_BYTES) this.#settle()
  }

  finish(): Blob {
    this.#zip.end()
    this.#settle()
    return new Blob(this.#parts, { type: 'application/zip' })
  }
}

export interface StoredEntry {
  readonly path: string
  readonly bytes: number
  /** False when it's compressed or encrypted, so it can't be read. */
  readonly stored: boolean
  /** CRC-32 of the entry's bytes, as the directory gives it. */
  readonly crc: number
  /** Where its local header starts. */
  readonly offset: number
  /** Where the next entry, or the directory, starts: its data ends by here. */
  readonly limit: number
}

const SIGNATURE = {
  local: 0x04034b50,
  directory: 0x02014b50,
  end: 0x06054b50,
  end64: 0x06064b50,
  locator64: 0x07064b50,
}
const LOCAL_BYTES = 30
const DIRECTORY_BYTES = 46
const END_BYTES = 22
const LOCATOR64_BYTES = 20
const END64_BYTES = 56
/** A zip's comment, after its end record, is at most this long. */
const COMMENT_MAX = 0xffff
const ZIP64_EXTRA = 1
/** A 32-bit field holding this means the real value is in the zip64 record. */
const MAX32 = 0xffffffff
const MAX16 = 0xffff

const damaged = (detail: string) => new BackupError('damaged', detail)

async function read(file: Blob, start: number, end: number): Promise<DataView<ArrayBuffer>> {
  if (start < 0 || end > file.size || start > end) throw damaged('a range outside the file')
  try {
    return new DataView(await file.slice(start, end).arrayBuffer())
  } catch (error) {
    // The file was moved, changed or taken away since it was picked.
    throw new BackupError('damaged', 'the file could not be read', { cause: error })
  }
}

/** A 64-bit field, refusing one past what a number holds exactly. */
function uint64(view: DataView, offset: number): number {
  const value = Number(view.getBigUint64(offset, true))
  if (!Number.isSafeInteger(value)) throw damaged('a size out of range')
  return value
}

/** Where the directory is and how many entries it lists. */
async function findDirectory(file: Blob) {
  const tailStart = Math.max(0, file.size - END_BYTES - COMMENT_MAX)
  const tail = await read(file, tailStart, file.size)
  let end = tail.byteLength - END_BYTES
  while (
    end >= 0 &&
    !(
      tail.getUint32(end, true) === SIGNATURE.end &&
      end + END_BYTES + tail.getUint16(end + 20, true) === tail.byteLength
    )
  ) {
    end--
  }
  if (end < 0) throw new BackupError('not-a-backup', 'no zip directory')

  const at = tailStart + end
  const directory = {
    count: tail.getUint16(end + 10, true),
    bytes: tail.getUint32(end + 12, true),
    offset: tail.getUint32(end + 16, true),
    /** Everything the directory lists must end by here. */
    limit: at,
  }
  if (directory.count !== MAX16 && directory.bytes !== MAX32 && directory.offset !== MAX32) {
    return directory
  }
  // Exactly the largest value can also be the real one, when there's no zip64 record.
  if (at < LOCATOR64_BYTES) return directory
  const locator = await read(file, at - LOCATOR64_BYTES, at)
  if (locator.getUint32(0, true) !== SIGNATURE.locator64) return directory
  const at64 = uint64(locator, 8)
  const end64 = await read(file, at64, at64 + END64_BYTES)
  if (end64.getUint32(0, true) !== SIGNATURE.end64) throw damaged('no zip64 record')
  return {
    count: uint64(end64, 32),
    bytes: uint64(end64, 40),
    offset: uint64(end64, 48),
    limit: at64,
  }
}

/** An entry's zip64 sizes and offset, for whichever of the 32-bit fields are full. */
function readZip64(extra: DataView, fields: { stored: number; size: number; offset: number }) {
  if (fields.stored !== MAX32 && fields.size !== MAX32 && fields.offset !== MAX32) return fields
  let at = 0
  while (at + 4 <= extra.byteLength) {
    const id = extra.getUint16(at, true)
    const length = extra.getUint16(at + 2, true)
    at += 4
    if (at + length > extra.byteLength) break
    if (id === ZIP64_EXTRA) {
      const end = at + length
      const next = () => {
        if (at + 8 > end) throw damaged('a short zip64 field')
        at += 8
        return uint64(extra, at - 8)
      }
      // In this order, and only the full ones.
      const size = fields.size === MAX32 ? next() : fields.size
      const stored = fields.stored === MAX32 ? next() : fields.stored
      const offset = fields.offset === MAX32 ? next() : fields.offset
      return { stored, size, offset }
    }
    at += length
  }
  return fields
}

/**
 * Lists the zip's entries by path, reading only its directory. Throws `BackupError` for one that
 * isn't a zip, is over the limits, has a path that is repeated or leaves the zip, or whose entries
 * overlap or run past the file.
 */
export async function listStoredZip(
  file: Blob,
  limits: BackupLimits = BACKUP_LIMITS,
): Promise<Map<string, StoredEntry>> {
  const directory = await findDirectory(file)
  if (directory.count > limits.entries || directory.bytes > limits.directoryBytes) {
    throw new BackupError('too-large', 'the zip directory')
  }
  if (directory.offset + directory.bytes > directory.limit) throw damaged('a directory cut short')
  const view = await read(file, directory.offset, directory.offset + directory.bytes)
  const names = new TextDecoder('utf-8', { fatal: true })

  const found: Omit<StoredEntry, 'limit'>[] = []
  const seen = new Set<string>()
  let at = 0
  for (let index = 0; index < directory.count; index++) {
    if (at + DIRECTORY_BYTES > view.byteLength) throw damaged('a directory cut short')
    if (view.getUint32(at, true) !== SIGNATURE.directory) throw damaged('no directory entry')
    const flags = view.getUint16(at + 8, true)
    const method = view.getUint16(at + 10, true)
    const crc = view.getUint32(at + 16, true)
    const nameBytes = view.getUint16(at + 28, true)
    const extraBytes = view.getUint16(at + 30, true)
    const next = at + DIRECTORY_BYTES + nameBytes + extraBytes + view.getUint16(at + 32, true)
    if (next > view.byteLength) throw damaged('a directory cut short')

    let name: string
    try {
      name = names.decode(new Uint8Array(view.buffer, at + DIRECTORY_BYTES, nameBytes))
    } catch (error) {
      throw new BackupError('damaged', 'an unreadable name', { cause: error })
    }
    const path = safePath(name)
    if (path === null) throw damaged('an unsafe path')
    if (seen.has(path)) throw damaged('a repeated path')
    seen.add(path)

    const zip64 = readZip64(
      new DataView(view.buffer, at + DIRECTORY_BYTES + nameBytes, extraBytes),
      {
        stored: view.getUint32(at + 20, true),
        size: view.getUint32(at + 24, true),
        offset: view.getUint32(at + 42, true),
      },
    )
    const stored = method === 0 && (flags & 1) === 0
    if (stored && zip64.stored !== zip64.size) throw damaged('a stored entry of two sizes')
    found.push({ path, bytes: zip64.stored, stored, crc, offset: zip64.offset })
    at = next
  }

  // In file order, each entry must end before the next begins, and the last before the directory.
  found.sort((a, b) => a.offset - b.offset)
  const entries = new Map<string, StoredEntry>()
  for (const [index, entry] of found.entries()) {
    const limit = found[index + 1]?.offset ?? directory.offset
    if (entry.offset + LOCAL_BYTES + entry.bytes > limit) throw damaged('entries that overlap')
    entries.set(entry.path, { ...entry, limit })
  }
  return entries
}

function crc32(bytes: Uint8Array): number {
  const sum = new ZipPassThrough('')
  sum.ondata = () => {}
  sum.push(bytes, true)
  return sum.crc >>> 0
}

/** Reads one entry's bytes, checked against its CRC-32. The caller checks its size first. */
export async function readStoredEntry(file: Blob, entry: StoredEntry): Promise<Uint8Array> {
  if (!entry.stored) throw new BackupError('repacked')
  const header = await read(file, entry.offset, entry.offset + LOCAL_BYTES)
  if (header.getUint32(0, true) !== SIGNATURE.local) throw damaged('no entry where one is listed')
  const start = entry.offset + LOCAL_BYTES + header.getUint16(26, true) + header.getUint16(28, true)
  if (start + entry.bytes > entry.limit) throw damaged('entries that overlap')
  const bytes = new Uint8Array((await read(file, start, start + entry.bytes)).buffer)
  if (crc32(bytes) !== entry.crc) throw damaged(`${entry.path} has changed`)
  return bytes
}
