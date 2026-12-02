/**
 * Sample bytes in the origin private file system, under `samples/<hash>/`: the imported original
 * (`original.<ext>`) and the MD-7 copy (`md7.wav`). IndexedDB holds only the metadata.
 */
import type { FsaDirectoryHandle } from '@/lib/card/adapters/fsa-card-store'
import { isNamed, toWorkspaceError } from './errors'

const SAMPLES_DIR = 'samples'

export type RootProvider = FsaDirectoryHandle | (() => Promise<FsaDirectoryHandle>)

const defaultRoot = (): Promise<FsaDirectoryHandle> => {
  if (typeof navigator === 'undefined' || !navigator.storage?.getDirectory) {
    return Promise.reject(new DOMException('No OPFS', 'NotAllowedError'))
  }
  return navigator.storage.getDirectory()
}

export class OpfsBlobStore {
  readonly #root: RootProvider
  #samples: Promise<FsaDirectoryHandle> | undefined

  /** `root` defaults to `navigator.storage.getDirectory()`; tests pass a fake handle. */
  constructor(root: RootProvider = defaultRoot) {
    this.#root = root
  }

  #samplesDir(): Promise<FsaDirectoryHandle> {
    this.#samples ??= (async () => {
      const root = typeof this.#root === 'function' ? await this.#root() : this.#root
      return root.getDirectoryHandle(SAMPLES_DIR, { create: true })
    })()
    // Don't cache a failure: the next call may succeed (OPFS can be briefly unavailable).
    this.#samples.catch(() => (this.#samples = undefined))
    return this.#samples
  }

  /**
   * Writes every file into `samples/<hash>/`. If any write fails, the whole folder is removed, so
   * a sample is never left half written.
   */
  async write(hash: string, files: Record<string, Uint8Array>): Promise<void> {
    try {
      const dir = await (await this.#samplesDir()).getDirectoryHandle(hash, { create: true })
      for (const [name, bytes] of Object.entries(files)) {
        const writable = await (await dir.getFileHandle(name, { create: true })).createWritable()
        try {
          await writable.write(bytes.slice())
          await writable.close()
        } catch (error) {
          await writable.abort().catch(() => undefined)
          throw error
        }
      }
    } catch (error) {
      await this.remove(hash).catch(() => undefined)
      throw toWorkspaceError(error)
    }
  }

  async read(hash: string, name: string): Promise<Uint8Array> {
    try {
      const dir = await (await this.#samplesDir()).getDirectoryHandle(hash)
      const file = await (await dir.getFileHandle(name)).getFile()
      return new Uint8Array(await file.arrayBuffer())
    } catch (error) {
      throw toWorkspaceError(error)
    }
  }

  /** Removes `samples/<hash>/` and everything in it. Removing a missing folder is not an error. */
  async remove(hash: string): Promise<void> {
    try {
      await (await this.#samplesDir()).removeEntry(hash, { recursive: true })
    } catch (error) {
      if (!isNamed(error, 'NotFoundError')) throw toWorkspaceError(error)
    }
  }

  /** The hashes that have a folder. */
  async list(): Promise<string[]> {
    try {
      const hashes: string[] = []
      for await (const [name, entry] of (await this.#samplesDir()).entries()) {
        if (entry.kind === 'directory') hashes.push(name)
      }
      return hashes
    } catch (error) {
      throw toWorkspaceError(error)
    }
  }
}
