/**
 * An in-memory fake of the File System Access handles `FsaCardStore` uses, because jsdom has none.
 * It throws the same `DOMException` names as Chromium, and any method can be told to throw a
 * named error so tests can reach the store's error mapping and failure paths.
 */
import type { FsaDirectoryHandle, FsaFileHandle, FsaWritable } from '../fsa-card-store'

export type FakeMethod =
  | 'entries'
  | 'getDirectoryHandle'
  | 'getFileHandle'
  | 'removeEntry'
  | 'getFile'
  | 'createWritable'
  | 'write'
  | 'close'
  | 'move'
  | 'queryPermission'

interface Failure {
  method: FakeMethod
  errorName: string
  /** Entry the call is about: the argument for lookups and `removeEntry`, else the handle's own. */
  name?: string
}

const encoder = new TextEncoder()
const domError = (name: string) => new DOMException(`fake ${name}`, name)

export class FakeFileSystem {
  readonly root: FakeDirectoryHandle
  /** Supports `FileSystemFileHandle.move()`, like Chromium 110+. */
  readonly supportsMove: boolean
  permission: PermissionState
  readonly #failures: Failure[] = []

  constructor(
    files: Iterable<[string, Uint8Array | string]> = [],
    options: { name?: string; move?: boolean; permission?: PermissionState } = {},
  ) {
    this.supportsMove = options.move ?? true
    this.permission = options.permission ?? 'granted'
    this.root = new FakeDirectoryHandle(this, options.name ?? 'MD7')
    for (const [path, data] of files) {
      const parts = path.split('/')
      const name = parts.pop() ?? ''
      let dir = this.root
      for (const part of parts) {
        let child = dir.children.get(part)
        if (!child) dir.children.set(part, (child = new FakeDirectoryHandle(this, part)))
        if (!(child instanceof FakeDirectoryHandle)) throw new Error(`${part} is a file`)
        dir = child
      }
      const file = new FakeFileHandle(this, name, dir)
      file.data = typeof data === 'string' ? encoder.encode(data) : data.slice()
      dir.children.set(name, file)
    }
  }

  /** Makes `method` throw a `DOMException` named `errorName`, optionally only for one entry. */
  fail(method: FakeMethod, errorName: string, name?: string) {
    this.#failures.push({ method, errorName, name })
  }

  clearFailures() {
    this.#failures.length = 0
  }

  /** Reads a file without going through failures or permissions, for assertions. */
  peek(path: string): string | undefined {
    let entry: FakeDirectoryHandle | FakeFileHandle | undefined = this.root
    for (const part of path.split('/')) {
      entry = entry instanceof FakeDirectoryHandle ? entry.children.get(part) : undefined
    }
    return entry instanceof FakeFileHandle ? new TextDecoder().decode(entry.data) : undefined
  }

  check(method: FakeMethod, name: string) {
    const failure = this.#failures.find(
      (entry) => entry.method === method && (entry.name === undefined || entry.name === name),
    )
    if (failure) throw domError(failure.errorName)
  }

  assertWritable() {
    if (this.permission !== 'granted') throw domError('NotAllowedError')
  }
}

export class FakeFileHandle implements FsaFileHandle {
  readonly kind = 'file'
  data = new Uint8Array()
  move?: (destination: FsaDirectoryHandle, name: string) => Promise<void>
  readonly #fs: FakeFileSystem
  #name: string
  #parent: FakeDirectoryHandle

  constructor(fs: FakeFileSystem, name: string, parent: FakeDirectoryHandle) {
    this.#fs = fs
    this.#name = name
    this.#parent = parent
    if (fs.supportsMove) this.move = (destination, newName) => this.#move(destination, newName)
  }

  get name() {
    return this.#name
  }

  async getFile(): Promise<File> {
    this.#fs.check('getFile', this.#name)
    return new File([this.data.slice()], this.#name)
  }

  async createWritable(): Promise<FsaWritable> {
    this.#fs.check('createWritable', this.#name)
    this.#fs.assertWritable()
    // Like Chromium, writes go to a swap buffer that replaces the file only on close.
    const chunks: Uint8Array[] = []
    let open = true
    return {
      write: async (data) => {
        this.#fs.check('write', this.#name)
        if (!open) throw new TypeError('closed')
        chunks.push(data.slice())
      },
      close: async () => {
        this.#fs.check('close', this.#name)
        if (!open) throw new TypeError('closed')
        open = false
        const size = chunks.reduce((total, chunk) => total + chunk.byteLength, 0)
        const data = new Uint8Array(size)
        let offset = 0
        for (const chunk of chunks) {
          data.set(chunk, offset)
          offset += chunk.byteLength
        }
        this.data = data
      },
      abort: async () => {
        open = false
      },
    }
  }

  async #move(destination: FsaDirectoryHandle, name: string): Promise<void> {
    this.#fs.check('move', this.#name)
    this.#fs.assertWritable()
    if (!(destination instanceof FakeDirectoryHandle)) throw domError('TypeMismatchError')
    const existing = destination.children.get(name)
    if (existing instanceof FakeDirectoryHandle) throw domError('InvalidModificationError')
    this.#parent.children.delete(this.#name)
    // Replacing a file keeps its place in the listing, like overwriting on FAT.
    destination.children.set(name, this)
    this.#name = name
    this.#parent = destination
  }
}

export class FakeDirectoryHandle implements FsaDirectoryHandle {
  readonly kind = 'directory'
  readonly name: string
  readonly children = new Map<string, FakeDirectoryHandle | FakeFileHandle>()
  readonly #fs: FakeFileSystem

  constructor(fs: FakeFileSystem, name: string) {
    this.#fs = fs
    this.name = name
  }

  async *entries(): AsyncIterableIterator<[string, FakeDirectoryHandle | FakeFileHandle]> {
    this.#fs.check('entries', this.name)
    yield* this.children
  }

  async getDirectoryHandle(
    name: string,
    options: { create?: boolean } = {},
  ): Promise<FakeDirectoryHandle> {
    this.#fs.check('getDirectoryHandle', name)
    const child = this.children.get(name)
    if (child instanceof FakeDirectoryHandle) return child
    if (child) throw domError('TypeMismatchError')
    if (!options.create) throw domError('NotFoundError')
    this.#fs.assertWritable()
    const created = new FakeDirectoryHandle(this.#fs, name)
    this.children.set(name, created)
    return created
  }

  async getFileHandle(name: string, options: { create?: boolean } = {}): Promise<FakeFileHandle> {
    this.#fs.check('getFileHandle', name)
    const child = this.children.get(name)
    if (child instanceof FakeFileHandle) return child
    if (child) throw domError('TypeMismatchError')
    if (!options.create) throw domError('NotFoundError')
    this.#fs.assertWritable()
    const created = new FakeFileHandle(this.#fs, name, this)
    this.children.set(name, created)
    return created
  }

  async removeEntry(name: string, options: { recursive?: boolean } = {}): Promise<void> {
    this.#fs.check('removeEntry', name)
    this.#fs.assertWritable()
    const child = this.children.get(name)
    if (!child) throw domError('NotFoundError')
    if (child instanceof FakeDirectoryHandle && child.children.size > 0 && !options.recursive) {
      throw domError('InvalidModificationError')
    }
    this.children.delete(name)
  }

  async queryPermission(descriptor: { mode: 'read' | 'readwrite' }): Promise<PermissionState> {
    this.#fs.check('queryPermission', this.name)
    return descriptor.mode === 'read' ? 'granted' : this.#fs.permission
  }
}
