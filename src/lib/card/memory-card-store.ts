import {
  CardStoreError,
  normaliseCardPath,
  parentPath,
  type CardEntry,
  type CardStore,
} from '@/lib/card/card-store'

const encoder = new TextEncoder()

/**
 * An in-memory `CardStore` for tests and the emulator. Entries keep insertion order, like a fresh
 * FAT folder, and folders are created implicitly by writes.
 */
export class MemoryCardStore implements CardStore {
  readonly label: string
  readonly writable: boolean
  readonly #files = new Map<string, Uint8Array>()
  readonly #dirs = new Set<string>()

  constructor(
    files: Iterable<[string, Uint8Array | string]> = [],
    options: { label?: string; writable?: boolean } = {},
  ) {
    this.label = options.label ?? 'MD7'
    this.writable = options.writable ?? true
    for (const [path, data] of files) this.#put(normaliseCardPath(path), data)
  }

  async list(dir = ''): Promise<CardEntry[]> {
    const folder = normaliseCardPath(dir)
    if (folder !== '' && !this.#dirs.has(folder)) {
      throw new CardStoreError(this.#files.has(folder) ? 'not-a-folder' : 'not-found', dir)
    }
    return this.#entries().filter((entry) => parentPath(entry.path) === folder)
  }

  async *walk(): AsyncIterable<CardEntry> {
    const entries = this.#entries()
    const visit = function* (folder: string): Generator<CardEntry> {
      for (const entry of entries) {
        if (parentPath(entry.path) !== folder) continue
        yield entry
        if (entry.kind === 'dir') yield* visit(entry.path)
      }
    }
    yield* visit('')
  }

  async exists(path: string): Promise<boolean> {
    const key = normaliseCardPath(path)
    return key === '' || this.#files.has(key) || this.#dirs.has(key)
  }

  async read(path: string): Promise<Uint8Array> {
    return this.#file(path).slice()
  }

  async readRange(path: string, offset: number, length: number): Promise<Uint8Array> {
    return this.#file(path).slice(offset, offset + length)
  }

  async write(path: string, data: Uint8Array | string): Promise<void> {
    this.#assertWritable(path)
    const key = normaliseCardPath(path)
    if (key === '' || this.#dirs.has(key)) throw new CardStoreError('not-a-file', path)
    this.#put(key, data)
  }

  async remove(path: string): Promise<void> {
    this.#assertWritable(path)
    const key = normaliseCardPath(path)
    if (this.#files.delete(key)) return
    if (!this.#dirs.has(key)) throw new CardStoreError('not-found', path)
    const prefix = `${key}/`
    // Deleting during iteration is safe for Map and Set.
    for (const file of this.#files.keys()) if (file.startsWith(prefix)) this.#files.delete(file)
    for (const dir of this.#dirs) if (dir === key || dir.startsWith(prefix)) this.#dirs.delete(dir)
  }

  async rename(from: string, to: string): Promise<void> {
    this.#assertWritable(from)
    const source = normaliseCardPath(from)
    const data = this.#file(source)
    const target = normaliseCardPath(to)
    if (target === '' || this.#dirs.has(target)) throw new CardStoreError('not-a-file', to)
    this.#files.delete(source)
    this.#put(target, data)
  }

  #put(key: string, data: Uint8Array | string) {
    for (let dir = parentPath(key); dir !== ''; dir = parentPath(dir)) {
      if (this.#files.has(dir)) throw new CardStoreError('not-a-folder', dir)
      this.#dirs.add(dir)
    }
    // Replacing a file keeps its place in the listing, like overwriting on FAT.
    this.#files.set(key, typeof data === 'string' ? encoder.encode(data) : data.slice())
  }

  #file(path: string): Uint8Array {
    const key = normaliseCardPath(path)
    const data = this.#files.get(key)
    if (data) return data
    throw new CardStoreError(this.#dirs.has(key) ? 'not-a-file' : 'not-found', path)
  }

  #assertWritable(path: string) {
    if (!this.writable) throw new CardStoreError('read-only', path)
  }

  #entries(): CardEntry[] {
    const seen = new Set<string>()
    const entries: CardEntry[] = []
    // Folders appear where their first file was added, which matches insertion order on FAT.
    for (const [path, data] of this.#files) {
      for (const dir of ancestors(path)) {
        if (seen.has(dir) || !this.#dirs.has(dir)) continue
        seen.add(dir)
        entries.push({ path: dir, kind: 'dir' })
      }
      entries.push({ path, kind: 'file', size: data.byteLength })
    }
    for (const dir of this.#dirs) {
      if (!seen.has(dir)) entries.push({ path: dir, kind: 'dir' })
    }
    return entries
  }
}

function ancestors(path: string): string[] {
  const result: string[] = []
  for (let dir = parentPath(path); dir !== ''; dir = parentPath(dir)) result.unshift(dir)
  return result
}
