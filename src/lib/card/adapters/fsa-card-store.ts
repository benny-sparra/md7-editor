import {
  CardStoreError,
  baseName,
  normaliseCardPath,
  parentPath,
  type CardEntry,
  type CardStore,
  type CardStoreErrorCode,
} from '@/lib/card/card-store'

/**
 * The parts of the File System Access API the store uses. Real `FileSystemDirectoryHandle`s fit
 * these shapes, and so does the in-memory fake in `test/fake-fs-handle.ts`. `move` and the
 * permission methods are Chromium additions that TypeScript's DOM library leaves out.
 */
export interface FsaWritable {
  write(data: Uint8Array<ArrayBuffer>): Promise<void>
  close(): Promise<void>
  abort(reason?: unknown): Promise<void>
}

export interface FsaFileHandle {
  readonly kind: 'file'
  readonly name: string
  getFile(): Promise<File>
  createWritable(): Promise<FsaWritable>
  move?(destination: FsaDirectoryHandle, name: string): Promise<void>
}

export interface FsaDirectoryHandle {
  readonly kind: 'directory'
  readonly name: string
  entries(): AsyncIterable<[string, FsaFileHandle | FsaDirectoryHandle]>
  getDirectoryHandle(name: string, options?: { create?: boolean }): Promise<FsaDirectoryHandle>
  getFileHandle(name: string, options?: { create?: boolean }): Promise<FsaFileHandle>
  removeEntry(name: string, options?: { recursive?: boolean }): Promise<void>
  queryPermission?(descriptor: { mode: 'read' | 'readwrite' }): Promise<PermissionState>
}

type PickerWindow = typeof globalThis & {
  showDirectoryPicker?: (options: { mode: 'readwrite'; id: string }) => Promise<FsaDirectoryHandle>
}

const encoder = new TextEncoder()

/**
 * Folders macOS and Windows keep at the top of a removable drive, in lower case. The system can
 * refuse to read them (macOS does for `.Spotlight-V100`), and nothing in them belongs to the card.
 */
const SYSTEM_FOLDERS = new Set([
  '.fseventsd',
  '.spotlight-v100',
  '.temporaryitems',
  '.trashes',
  'system volume information',
])

/**
 * Turns a DOM error into a `CardStoreError`, keeping the original as `cause`. `TypeMismatchError`
 * means the entry exists but is the wrong kind, so the caller says which kind it wanted.
 */
export function toCardStoreError(
  error: unknown,
  path?: string,
  mismatch: 'not-a-file' | 'not-a-folder' = 'not-a-file',
): CardStoreError {
  if (error instanceof CardStoreError) return error
  const name = typeof error === 'object' && error !== null && 'name' in error ? error.name : ''
  const codes: Record<string, CardStoreErrorCode> = {
    NotAllowedError: 'not-allowed',
    NotFoundError: 'not-found',
    QuotaExceededError: 'quota',
    TypeMismatchError: mismatch,
  }
  const code = (typeof name === 'string' && Object.hasOwn(codes, name) && codes[name]) || 'unknown'
  return new CardStoreError(code, path || undefined, { cause: error })
}

const isNamed = (error: unknown, name: string) =>
  typeof error === 'object' && error !== null && 'name' in error && error.name === name

/** How a missing or wrong-kind folder on the way to a path is reported. */
type FolderMode = 'lookup' | 'create' | 'target'

/** A `CardStore` over a folder the user picked, or any other `FileSystemDirectoryHandle`. */
export class FsaCardStore implements CardStore {
  readonly label: string
  readonly writable: boolean
  readonly #root: FsaDirectoryHandle

  /** Wraps a handle, asking the browser whether it may already be written. */
  static async open(root: FsaDirectoryHandle): Promise<FsaCardStore> {
    return new FsaCardStore(root, await canWrite(root))
  }

  constructor(root: FsaDirectoryHandle, writable: boolean) {
    this.#root = root
    this.label = root.name
    this.writable = writable
  }

  async list(dir = ''): Promise<CardEntry[]> {
    return this.#run(dir, async () => {
      const folder = normaliseCardPath(dir)
      return this.#children(await this.#folder(folder, 'target', dir), folder)
    })
  }

  async *walk(): AsyncIterable<CardEntry> {
    const children = this.#children.bind(this)
    const visit = async function* (
      handle: FsaDirectoryHandle,
      path: string,
    ): AsyncGenerator<CardEntry> {
      for (const entry of await children(handle, path)) {
        // `entry.path` is a bare name only at the top of the card, where these folders live.
        if (entry.kind === 'dir' && SYSTEM_FOLDERS.has(entry.path.toLowerCase())) continue
        yield entry
        if (entry.kind === 'dir') {
          yield* visit(await handle.getDirectoryHandle(baseName(entry.path)), entry.path)
        }
      }
    }
    try {
      yield* visit(this.#root, '')
    } catch (error) {
      throw toCardStoreError(error)
    }
  }

  async exists(path: string): Promise<boolean> {
    const key = normaliseCardPath(path)
    if (key === '') return true
    try {
      const parent = await this.#folder(parentPath(key), 'lookup', path)
      return (await entryKind(parent, baseName(key))) !== null
    } catch (error) {
      if (error instanceof CardStoreError && error.code === 'not-found') return false
      throw toCardStoreError(error, path)
    }
  }

  async read(path: string): Promise<Uint8Array> {
    return this.#run(path, async () => {
      const file = await (await this.#file(path, false)).getFile()
      return new Uint8Array(await file.arrayBuffer())
    })
  }

  async readRange(path: string, offset: number, length: number): Promise<Uint8Array> {
    return this.#run(path, async () => {
      const file = await (await this.#file(path, false)).getFile()
      return new Uint8Array(await file.slice(offset, offset + length).arrayBuffer())
    })
  }

  async write(path: string, data: Uint8Array | string): Promise<void> {
    this.#assertWritable(path)
    return this.#run(path, async () => {
      const handle = await this.#file(path, true)
      const writable = await handle.createWritable()
      try {
        await writable.write(typeof data === 'string' ? encoder.encode(data) : new Uint8Array(data))
        await writable.close()
      } catch (error) {
        // Chromium writes to a swap file, so aborting leaves the old contents in place.
        await writable.abort().catch(() => undefined)
        throw error
      }
    })
  }

  async remove(path: string): Promise<void> {
    this.#assertWritable(path)
    return this.#run(path, async () => {
      const key = normaliseCardPath(path)
      if (key === '') throw new CardStoreError('not-found', path)
      const parent = await this.#folder(parentPath(key), 'lookup', path)
      await parent.removeEntry(baseName(key), { recursive: true })
    })
  }

  async rename(from: string, to: string): Promise<void> {
    this.#assertWritable(from)
    const source = normaliseCardPath(from)
    const handle = await this.#run(from, () => this.#file(source, false))
    return this.#run(to, async () => {
      const target = normaliseCardPath(to)
      if (target === '') throw new CardStoreError('not-a-file', to)
      if (target === source) return
      const folder = await this.#folder(parentPath(target), 'create', to)
      if ((await entryKind(folder, baseName(target))) === 'dir') {
        throw new CardStoreError('not-a-file', to)
      }
      if (handle.move) {
        // Chromium's move replaces an existing file, which the atomic manifest save relies on.
        await handle.move(folder, baseName(target))
        return
      }
      await this.write(target, await this.read(source))
      await this.remove(source)
    })
  }

  async #children(handle: FsaDirectoryHandle, path: string): Promise<CardEntry[]> {
    const entries: CardEntry[] = []
    for await (const [name, child] of handle.entries()) {
      const entryPath = path === '' ? name : `${path}/${name}`
      entries.push(
        child.kind === 'file'
          ? { path: entryPath, kind: 'file', size: (await child.getFile()).size }
          : { path: entryPath, kind: 'dir' },
      )
    }
    return entries
  }

  /**
   * Walks to a folder. A file in the way means `not-found` when looking something up (like the
   * memory store), `not-a-folder` when creating folders or when the folder itself is a file.
   */
  async #folder(path: string, mode: FolderMode, original: string): Promise<FsaDirectoryHandle> {
    let handle = this.#root
    const segments = path === '' ? [] : path.split('/')
    for (const [index, segment] of segments.entries()) {
      try {
        handle = await handle.getDirectoryHandle(segment, { create: mode === 'create' })
      } catch (error) {
        const last = index === segments.length - 1
        if (isNamed(error, 'TypeMismatchError') && mode === 'lookup') {
          throw new CardStoreError('not-found', original, { cause: error })
        }
        if (isNamed(error, 'TypeMismatchError') && mode === 'target' && !last) {
          throw new CardStoreError('not-found', original, { cause: error })
        }
        throw toCardStoreError(error, original, 'not-a-folder')
      }
    }
    return handle
  }

  async #file(path: string, create: boolean): Promise<FsaFileHandle> {
    const key = normaliseCardPath(path)
    if (key === '') throw new CardStoreError('not-a-file', path)
    const parent = await this.#folder(parentPath(key), create ? 'create' : 'lookup', path)
    try {
      return await parent.getFileHandle(baseName(key), { create })
    } catch (error) {
      throw toCardStoreError(error, path, 'not-a-file')
    }
  }

  async #run<T>(path: string, task: () => Promise<T>): Promise<T> {
    try {
      return await task()
    } catch (error) {
      throw toCardStoreError(error, path)
    }
  }

  #assertWritable(path: string) {
    if (!this.writable) throw new CardStoreError('read-only', path)
  }
}

async function entryKind(folder: FsaDirectoryHandle, name: string): Promise<'file' | 'dir' | null> {
  for (const [method, kind] of [
    ['getFileHandle', 'file'],
    ['getDirectoryHandle', 'dir'],
  ] as const) {
    try {
      await folder[method](name)
      return kind
    } catch (error) {
      if (!isNamed(error, 'TypeMismatchError') && !isNamed(error, 'NotFoundError')) throw error
    }
  }
  return null
}

export async function canWrite(root: FsaDirectoryHandle): Promise<boolean> {
  // Handles without permission methods (older OPFS builds) are always writable.
  if (!root.queryPermission) return true
  try {
    return (await root.queryPermission({ mode: 'readwrite' })) === 'granted'
  } catch (error) {
    throw toCardStoreError(error)
  }
}

/**
 * Asks the user for the card folder. Returns `null` if they cancel the picker. Check
 * `cardSupport().picker` first: browsers without the picker get an `unknown` error.
 */
export async function openCardWithPicker(): Promise<FsaCardStore | null> {
  const picker = (globalThis as PickerWindow).showDirectoryPicker
  if (!picker) throw new CardStoreError('unknown', undefined, { cause: 'no showDirectoryPicker' })
  let handle: FsaDirectoryHandle
  try {
    handle = await picker({ mode: 'readwrite', id: 'md7-card' })
  } catch (error) {
    if (isNamed(error, 'AbortError')) return null
    throw toCardStoreError(error)
  }
  return FsaCardStore.open(handle)
}
