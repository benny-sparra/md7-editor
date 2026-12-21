/**
 * The MD-7's own SD card as a `CardStore`, reached over USB with the SysEx session
 * (docs/plan/sysex-sync.md §3). The existing sync (`planApply`, `applyPlan`, `importCard`) then
 * works unchanged, without a card reader or the File System Access picker.
 *
 * What differs from a folder:
 * - The device writes only inside a sync (`SYNC_BEGIN` … `SYNC_END`). `sync()` holds one open for
 *   a whole apply, so the MD-7 reloads once. A write made outside `sync()` opens and closes its own.
 * - It compares by content: `hash()` asks the device for a file's SHA-256, so the planner reads
 *   nothing it doesn't need to.
 * - The firmware writes only files in the root and in `SETS/`, makes `SETS/` itself, and deletes
 *   only files (spec §6.4). A folder that has been emptied by `remove` stays on the card.
 *
 * A file's size comes from its folder's listing, which the device is slow to make, so listings are
 * kept. `list()` and `walk()` always ask again; this store's own changes update what is kept.
 *
 * Everything the device sends is untrusted: names, sizes and file contents arrive as the session
 * decoded them, and sizes are checked here before they decide how much is read.
 */
import {
  CardStoreError,
  baseName,
  normaliseCardPath,
  parentPath,
  type CardEntry,
  type CardStore,
  type CardStoreErrorCode,
} from '@/lib/card/card-store'
import { SessionError, type Md7Session, type SessionErrorCode } from '@/lib/sysex/session'

/** The most `read` brings in at once; a whole WAV on a card is far below this. */
export const MAX_DEVICE_READ = 512 * 1024 * 1024

export interface SyncOptions {
  /** Stops the sync at the next write; the file in flight is dropped by the device. */
  signal?: AbortSignal
  /** Bytes of the file being written so far. */
  onProgress?: (bytes: number) => void
}

/** A store that can say what a file holds without reading it. */
export interface HashingCardStore extends CardStore {
  /** The file's SHA-256 as lowercase hex. */
  hash(path: string): Promise<string>
}

/** A card reached over a link slow enough that the whole apply runs as one sync. */
export interface SyncingCardStore extends HashingCardStore {
  readonly viaDevice: true
  /** Free space on the card, in KiB. */
  readonly freeKib: number
  /** Whether the MD-7's firmware plays the edited patches in `patches.txt`. */
  readonly playsPatches: boolean
  /** Runs `run` between `SYNC_BEGIN` and `SYNC_END`, so every write inside shares one sync. */
  sync<T>(run: () => Promise<T>, options?: SyncOptions): Promise<T>
}

export function isHashingStore(store: CardStore): store is HashingCardStore {
  return typeof (store as Partial<HashingCardStore>).hash === 'function'
}

export function isSyncingStore(store: CardStore): store is SyncingCardStore {
  return (store as Partial<SyncingCardStore>).viaDevice === true
}

export interface DeviceCardStoreOptions {
  /** The digest sent with each write. SHA-256 from the platform by default. */
  sha256?: (data: Uint8Array) => Promise<Uint8Array> | Uint8Array
}

const FROM_DEVICE: Partial<Record<SessionErrorCode, CardStoreErrorCode>> = {
  'not-found': 'not-found',
  'invalid-path': 'invalid-path',
  'no-space': 'quota',
  // A path that doesn't fit in a message, or has a character the protocol can't carry.
  'too-long': 'invalid-path',
  'bad-argument': 'invalid-path',
}

const platformSha256 = async (data: Uint8Array) =>
  new Uint8Array(await crypto.subtle.digest('SHA-256', data.slice()))

const hex = (bytes: Uint8Array) =>
  Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('')

/** A session failure as the store's error, keeping it as the cause so the UI can say more. */
function fail(error: unknown, path?: string): never {
  if (error instanceof SessionError) {
    throw new CardStoreError(FROM_DEVICE[error.code] ?? 'unknown', path, { cause: error })
  }
  throw error
}

export class DeviceCardStore implements SyncingCardStore {
  readonly viaDevice = true as const
  readonly label: string
  readonly writable: boolean
  readonly freeKib: number
  readonly playsPatches: boolean
  private readonly session: Md7Session
  private readonly sha256: NonNullable<DeviceCardStoreOptions['sha256']>
  /** Set while `sync()` holds the device open. */
  private explicit: SyncOptions | null = null
  private queue: Promise<unknown> = Promise.resolve()
  /** The last listing of each folder, for looking files up. */
  private readonly listings = new Map<string, CardEntry[]>()

  private constructor(
    session: Md7Session,
    info: { label: string; freeKib: number },
    options: DeviceCardStoreOptions,
  ) {
    this.session = session
    this.label = info.label
    this.freeKib = info.freeKib
    this.writable = session.device.capabilities.cardWrite
    this.playsPatches = session.device.capabilities.patchEdits
    this.sha256 = options.sha256 ?? platformSha256
  }

  /** Asks the device about its card. Rejects with a `SessionError`, `no-card` if none is in. */
  static async open(
    session: Md7Session,
    options: DeviceCardStoreOptions = {},
  ): Promise<DeviceCardStore> {
    let info
    try {
      info = await session.cardInfo()
    } catch (error) {
      return fail(error)
    }
    if (!info.mounted) throw new SessionError('no-card')
    return new DeviceCardStore(
      session,
      { label: info.label.trim() || 'MD-7', freeKib: info.freeKib },
      options,
    )
  }

  async list(dir = ''): Promise<CardEntry[]> {
    const path = normaliseCardPath(dir)
    try {
      const entries = await this.session.list(path)
      const listed = entries.map((entry) => {
        const full = path ? `${path}/${entry.name}` : entry.name
        return entry.kind === 'folder'
          ? { path: full, kind: 'dir' as const }
          : { path: full, kind: 'file' as const, size: entry.size }
      })
      this.listings.set(path, listed)
      return [...listed]
    } catch (error) {
      // The device says "not found" for a file where a folder was asked for.
      if (error instanceof SessionError && error.code === 'not-found' && path) {
        const found = await this.find(path).catch(() => undefined)
        if (found?.kind === 'file') {
          throw new CardStoreError('not-a-folder', path, { cause: error })
        }
      }
      return fail(error, path)
    }
  }

  async *walk(): AsyncIterable<CardEntry> {
    // Depth first: a folder's children come straight after it, in the order the device lists them.
    const visit = async function* (store: DeviceCardStore, dir: string): AsyncGenerator<CardEntry> {
      for (const entry of await store.list(dir)) {
        yield entry
        if (entry.kind !== 'dir') continue
        try {
          yield* visit(store, entry.path)
        } catch (error) {
          // The firmware won't list a folder whose name FAT would trim or refuse (spec §6.4), such
          // as one ending in a dot. It stays in the listing, with its contents out of reach.
          const code = error instanceof CardStoreError ? error.code : null
          if (code !== 'invalid-path' && code !== 'not-found') throw error
        }
      }
    }
    yield* visit(this, '')
  }

  async exists(path: string): Promise<boolean> {
    const normal = normaliseCardPath(path)
    if (normal === '') return true
    try {
      return (await this.find(normal)) !== undefined
    } catch (error) {
      if (error instanceof CardStoreError && ['not-found', 'not-a-folder'].includes(error.code)) {
        return false
      }
      throw error
    }
  }

  async read(path: string): Promise<Uint8Array> {
    const { normal, size } = await this.file(path)
    return this.fetch(normal, 0, size)
  }

  async readRange(path: string, offset: number, length: number): Promise<Uint8Array> {
    const { normal, size } = await this.file(path)
    const start = Math.max(0, Math.floor(offset))
    const end = Math.min(size, start + Math.max(0, Math.floor(length)))
    return end > start ? this.fetch(normal, start, end - start) : new Uint8Array()
  }

  async hash(path: string): Promise<string> {
    const { normal } = await this.file(path)
    try {
      return hex(await this.session.hash(normal))
    } catch (error) {
      return fail(error, normal)
    }
  }

  async write(path: string, data: Uint8Array | string): Promise<void> {
    this.mustBeWritable(path)
    const normal = normaliseCardPath(path)
    if (normal === '') throw new CardStoreError('not-a-file', path)
    const bytes = typeof data === 'string' ? new TextEncoder().encode(data) : data.slice()
    const existing = await this.find(normal).catch((error: unknown) => {
      // A folder that isn't there yet is made by the device, as the other stores do.
      if (error instanceof CardStoreError && error.code === 'not-found') return undefined
      throw error
    })
    if (existing?.kind === 'dir') throw new CardStoreError('not-a-file', normal)
    const digest = await this.sha256(bytes)
    const before = this.listings.get(parentPath(normal))
    await this.inSync(async () => {
      const options = this.explicit
      if (options?.signal?.aborted) throw new SessionError('aborted')
      try {
        await this.session.writeFile(normal, bytes, digest, {
          ...(options?.signal && { signal: options.signal }),
          ...(options?.onProgress && { onProgress: options.onProgress }),
        })
      } catch (error) {
        fail(error, normal)
      } finally {
        // Until it is known to be written, the folder has to be listed again.
        this.forget(parentPath(normal))
      }
      if (before) {
        const written = { path: normal, kind: 'file' as const, size: bytes.length }
        this.listings.set(parentPath(normal), [
          ...before.filter((entry) => entry.path !== normal),
          written,
        ])
      }
    })
  }

  async remove(path: string): Promise<void> {
    this.mustBeWritable(path)
    const normal = normaliseCardPath(path)
    if (normal === '') throw new CardStoreError('not-a-file', path)
    const entry = await this.find(normal)
    if (!entry) throw new CardStoreError('not-found', normal)
    // Deepest first. The device deletes files only, so the emptied folders stay.
    const files: string[] = []
    const gather = async (target: CardEntry) => {
      if (target.kind === 'file') return void files.push(target.path)
      for (const child of await this.list(target.path)) await gather(child)
    }
    await gather(entry)
    await this.inSync(async () => {
      for (const file of files) {
        try {
          await this.session.remove(file)
        } catch (error) {
          fail(error, file)
        } finally {
          this.listings.clear()
        }
      }
    })
  }

  async rename(from: string, to: string): Promise<void> {
    this.mustBeWritable(from)
    const source = normaliseCardPath(from)
    const target = normaliseCardPath(to)
    const entry = source === '' ? undefined : await this.find(source)
    if (!entry) throw new CardStoreError('not-found', source)
    if (entry.kind === 'dir') throw new CardStoreError('not-a-file', source)
    const taken = target === '' ? undefined : await this.find(target).catch(() => undefined)
    if (target === '' || taken?.kind === 'dir') throw new CardStoreError('not-a-file', target)
    await this.inSync(async () => {
      try {
        await this.session.rename(source, target)
      } catch (error) {
        fail(error, source)
      } finally {
        this.listings.clear()
      }
    })
  }

  sync<T>(run: () => Promise<T>, options: SyncOptions = {}): Promise<T> {
    // A second sync inside the first shares it.
    if (this.explicit) return run()
    return this.exclusive(async () => {
      this.explicit = options
      try {
        return await this.runSync(run)
      } finally {
        this.explicit = null
      }
    })
  }

  private mustBeWritable(path: string): void {
    if (!this.writable) throw new CardStoreError('read-only', path)
  }

  /** Runs `run` in the open sync, or in one of its own. */
  private inSync<T>(run: () => Promise<T>): Promise<T> {
    return this.explicit ? run() : this.exclusive(() => this.runSync(run))
  }

  /** One sync at a time: the device holds one. */
  private exclusive<T>(run: () => Promise<T>): Promise<T> {
    const result = this.queue.then(run, run)
    this.queue = result.catch(() => undefined)
    return result
  }

  private async runSync<T>(run: () => Promise<T>): Promise<T> {
    try {
      await this.session.syncBegin()
    } catch (error) {
      return fail(error)
    }
    let result: T
    try {
      result = await run()
    } catch (error) {
      // The device drops what was open when the sync ends; the first failure is the one to report.
      await this.session.syncEnd().catch(() => undefined)
      throw error
    }
    try {
      await this.session.syncEnd()
    } catch (error) {
      return fail(error)
    }
    return result
  }

  /** Drops what is kept about a folder, and about its parent if the write may have made it. */
  private forget(dir: string): void {
    this.listings.delete(dir)
    if (dir !== '' && !this.listings.get('')?.some((entry) => entry.path === dir)) {
      this.listings.delete('')
    }
  }

  /** The entry at `path`, or undefined. Throws `not-found` or `not-a-folder` for a bad parent. */
  private async find(path: string): Promise<CardEntry | undefined> {
    const name = baseName(path)
    const parent = parentPath(path)
    const entries = this.listings.get(parent) ?? (await this.list(parent))
    return entries.find((entry) => baseName(entry.path) === name)
  }

  /** A file's size, checked: a folder or a missing path throws. */
  private async file(path: string): Promise<{ normal: string; size: number }> {
    const normal = normaliseCardPath(path)
    const entry = normal === '' ? undefined : await this.find(normal)
    if (normal === '' || entry?.kind === 'dir') throw new CardStoreError('not-a-file', normal)
    if (!entry) throw new CardStoreError('not-found', normal)
    const size = entry.size ?? 0
    if (size > MAX_DEVICE_READ) throw new CardStoreError('quota', normal)
    return { normal, size }
  }

  private async fetch(path: string, offset: number, length: number): Promise<Uint8Array> {
    try {
      const data = await this.session.read(path, offset, length)
      if (data.length > length) throw new SessionError('bad-reply')
      return data
    } catch (error) {
      return fail(error, path)
    }
  }
}
