/**
 * What the browser offers the editor beyond the card (`cardSupport`): Web MIDI and how much the
 * local workspace may store. Every function takes the global scope so tests can pass a fake.
 */

/** `navigator.requestMIDIAccess`, which the MD-7 link needs (Chromium browsers, over HTTPS). */
export function midiSupported(scope: typeof globalThis = globalThis): boolean {
  return (
    typeof (scope.navigator as { requestMIDIAccess?: unknown } | undefined)?.requestMIDIAccess ===
    'function'
  )
}

export interface StorageStatus {
  /** Bytes this site stores (IndexedDB, OPFS and caches), or `null` when the browser won't say. */
  usage: number | null
  /** Bytes it may store before the browser refuses, or `null` when the browser won't say. */
  quota: number | null
  /** Whether the browser has promised not to clear the data under storage pressure. */
  persisted: boolean | null
}

/** How much the workspace uses, and whether it is kept; `null` without the Storage API. */
export async function storageStatus(
  scope: typeof globalThis = globalThis,
): Promise<StorageStatus | null> {
  const storage = scope.navigator?.storage
  if (!storage || typeof storage.estimate !== 'function') return null
  const [estimate, persisted] = await Promise.all([
    storage.estimate().catch(() => null),
    typeof storage.persisted === 'function' ? storage.persisted().catch(() => null) : null,
  ])
  return {
    usage: estimate?.usage ?? null,
    quota: estimate?.quota ?? null,
    persisted,
  }
}

/** Asks the browser to keep the workspace under storage pressure; resolves whether it agreed. */
export async function persistStorage(scope: typeof globalThis = globalThis): Promise<boolean> {
  const storage = scope.navigator?.storage
  if (!storage || typeof storage.persist !== 'function') return false
  return storage.persist().catch(() => false)
}

/** The address of this page with the emulator turned on or off (`isEmulatorMode`). */
export function emulatorHref(location: Pick<Location, 'pathname' | 'search'>, on: boolean): string {
  const params = new URLSearchParams(location.search)
  params.set('emulator', on ? '1' : '0')
  return `${location.pathname}?${params}`
}
