/**
 * The sound library (docs/plan/sound-library.md, LIB3): other people's DX7 voices, searched and
 * filtered by name, group, bank and MD-7 fit, with favourites, the open voice and `.syx` export.
 * Headless: the Library view renders it.
 *
 * The catalog (every voice's name and fit) is a large module, so it loads on first use rather than
 * with the app. Bank files are fetched when a voice in them is opened or exported, once each.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'

import { useDevice } from '@/lib/device/device-provider'
import { toDeviceErrorCode, type DeviceErrorCode } from '@/lib/device/errors'
import type { Dx7Voice } from '@/lib/patches/dx7'
import type { LibraryCatalogBank } from '@/lib/patches/library/catalog'
import type { LibraryBankResult, LibraryLoadErrorCode } from '@/lib/patches/library/load'
import type { LibrarySearchFilters } from '@/lib/patches/library/search'
import type {
  LibraryFitCode,
  LibraryGroup,
  LibraryVoiceEntry,
  LibraryVoiceId,
} from '@/lib/patches/library/types'
import { SysexError, encodeDx7VoiceSysex } from '@/lib/patches/sysex'

/** Why the library couldn't do something. Components turn these codes into text. */
type PatchLibraryErrorCode =
  /** Favourites couldn't be read or stored. */
  | DeviceErrorCode
  /** A bank file couldn't be loaded (`loadLibraryBank`). */
  | `library.${LibraryLoadErrorCode}`
  /** The catalog's code couldn't be loaded, as when the app went offline after an update. */
  | 'library.catalog'
  /** No voice in the catalog has this id, such as a favourite from an older catalog. */
  | 'library.unknown-voice'
  /**
   * The voice holds values beyond the DX7 data sheet, so it can't be written as a single-voice
   * dump. Its bank still exports, as the original file.
   */
  | 'library.out-of-range'

/** The catalog's code, loaded on first use. */
interface Catalog {
  readonly groups: readonly LibraryGroup[]
  readonly banks: readonly LibraryCatalogBank[]
  readonly search: (query: string, filters: LibrarySearchFilters) => LibraryVoiceEntry[]
  readonly loadBank: (id: string, fetch: Fetch) => Promise<LibraryBankResult>
}

type Fetch = (url: string) => Promise<Response>

let catalogLoad: Promise<Catalog> | undefined

/** Loads the catalog once per page; a failed load is tried again next time. */
function loadCatalog(): Promise<Catalog> {
  catalogLoad ??= Promise.all([
    import('@/lib/patches/library/catalog'),
    import('@/lib/patches/library/search'),
    import('@/lib/patches/library/load'),
  ]).then(
    ([catalog, search, load]) => ({
      groups: catalog.LIBRARY_GROUPS,
      banks: catalog.LIBRARY_BANKS,
      search: search.searchLibrary,
      loadBank: load.loadLibraryBank,
    }),
    (failure: unknown) => {
      catalogLoad = undefined
      throw failure
    },
  )
  return catalogLoad
}

export interface PatchLibraryRow {
  readonly entry: LibraryVoiceEntry
  readonly bank: LibraryCatalogBank
  readonly favourite: boolean
}

interface OpenBase {
  readonly entry: LibraryVoiceEntry
  readonly bank: LibraryCatalogBank
  readonly group: LibraryGroup
}

/** The voice shown in full, once its bank is loaded. */
export type PatchLibraryOpenVoice =
  | (OpenBase & { readonly status: 'loading' })
  | (OpenBase & {
      readonly status: 'ready'
      readonly voice: Dx7Voice
      /** Why the voice can't be exported on its own, or null when it can. */
      readonly voiceExportBlocked: 'library.out-of-range' | null
    })
  | (OpenBase & { readonly status: 'error'; readonly code: PatchLibraryErrorCode })

/** A `.syx` file to offer as a download. */
export type PatchLibraryExport =
  | { readonly ok: true; readonly bytes: Uint8Array; readonly fileName: string }
  | { readonly ok: false; readonly code: PatchLibraryErrorCode }

export interface PatchLibraryState {
  /** The catalog's code is loading, or failed to (`error` says why). */
  status: 'loading' | 'ready' | 'error'
  groups: readonly LibraryGroup[]
  banks: readonly LibraryCatalogBank[]
  query: string
  /** A `LibraryGroup.id`, or null for every group. */
  group: string | null
  /** A `LibraryBank.id`, or null for every bank (in the group). */
  bank: string | null
  /**
   * Only voices whose ignored settings are all in this list: `[]` keeps the voices the MD-7 plays
   * as written. Null keeps every voice.
   */
  fitWithin: readonly LibraryFitCode[] | null
  favouritesOnly: boolean
  /** The voices that pass the search and filters, in catalog order. */
  results: readonly PatchLibraryRow[]
  /** Every voice in the catalog. */
  total: number
  /** How many catalog voices each bank, and each group, lists. */
  sizes: ReadonlyMap<string, number>
  favourites: ReadonlySet<LibraryVoiceId>
  open: PatchLibraryOpenVoice | null
  /** The last thing that went wrong, until the next action that can fail succeeds. */
  error: PatchLibraryErrorCode | null
}

export interface PatchLibraryActions {
  setQuery: (query: string) => void
  /** Choosing a group drops a bank filter from another group. */
  setGroup: (group: string | null) => void
  setBank: (bank: string | null) => void
  setFitWithin: (fit: readonly LibraryFitCode[] | null) => void
  setFavouritesOnly: (on: boolean) => void
  /** Stars or unstars a voice. Resolves whether the change was stored. */
  toggleFavourite: (id: LibraryVoiceId) => Promise<boolean>
  /** Shows a voice, fetching its bank if need be. */
  openVoice: (id: LibraryVoiceId) => Promise<void>
  closeVoice: () => void
  /** A DX7 single-voice dump of the voice. */
  exportVoice: (id: LibraryVoiceId) => Promise<PatchLibraryExport>
  /** The bank's file as bundled: a DX7 32-voice bulk dump. */
  exportBank: (bank: string) => Promise<PatchLibraryExport>
}

/** A name from a file, made safe for a download's file name, or `fallback` when nothing is left. */
export function syxFileName(name: string, fallback: string): string {
  const safe = name
    .replace(/[^\w .()-]+/g, '-')
    .replace(/^[\s.-]+|[\s.]+$/g, '')
    .slice(0, 60)
  return `${safe || fallback}.syx`
}

/** The voice as a single-voice dump, or why it can't be one. */
function encodeVoice(voice: Dx7Voice): Uint8Array | 'library.out-of-range' | 'library.format' {
  try {
    return encodeDx7VoiceSysex(voice)
  } catch (failure) {
    if (failure instanceof SysexError && failure.code === 'out-of-range') {
      return 'library.out-of-range'
    }
    return 'library.format'
  }
}

export interface PatchLibraryOptions {
  /** How bank files are fetched; the browser's `fetch` by default. */
  fetch?: Fetch
}

const defaultFetch: Fetch = (url) => globalThis.fetch(url)

export function usePatchLibrary({ fetch = defaultFetch }: PatchLibraryOptions = {}): {
  state: PatchLibraryState
  actions: PatchLibraryActions
} {
  const { libraryFavourites } = useDevice()
  const [catalog, setCatalog] = useState<Catalog | null>(null)
  const [catalogFailed, setCatalogFailed] = useState(false)
  const [query, setQuery] = useState('')
  const [group, setGroupState] = useState<string | null>(null)
  const [bank, setBank] = useState<string | null>(null)
  const [fitWithin, setFitWithin] = useState<readonly LibraryFitCode[] | null>(null)
  const [favouritesOnly, setFavouritesOnly] = useState(false)
  const [favourites, setFavourites] = useState<ReadonlySet<LibraryVoiceId>>(new Set())
  const [open, setOpen] = useState<PatchLibraryOpenVoice | null>(null)
  const [error, setError] = useState<PatchLibraryErrorCode | null>(null)
  // Each bank's load, shared by opening and exporting; a failed one is dropped so it's tried again.
  const banks = useRef(new Map<string, Promise<LibraryBankResult>>())
  // The voice asked for last, so a slower earlier load doesn't replace it.
  const wanted = useRef<LibraryVoiceId | null>(null)
  const fetchRef = useRef(fetch)
  fetchRef.current = fetch

  useEffect(() => {
    let live = true
    loadCatalog()
      .then((loaded) => live && setCatalog(loaded))
      .catch(() => {
        if (!live) return
        setCatalogFailed(true)
        setError('library.catalog')
      })
    return () => {
      live = false
    }
  }, [])

  useEffect(() => {
    let live = true
    libraryFavourites
      .all()
      .then((ids) => live && setFavourites(new Set(ids)))
      .catch((failure: unknown) => live && setError(toDeviceErrorCode(failure)))
    return () => {
      live = false
    }
  }, [libraryFavourites])

  const bankById = useMemo(
    () => new Map((catalog?.banks ?? []).map((item) => [item.id, item])),
    [catalog],
  )

  const results = useMemo<PatchLibraryRow[]>(() => {
    if (!catalog) return []
    return catalog
      .search(query, {
        ...(group !== null && { group }),
        ...(bank !== null && { bank }),
        ...(fitWithin && { fitWithin }),
      })
      .flatMap((entry) => {
        const favourite = favourites.has(entry.id)
        const from = bankById.get(entry.bank)
        if ((favouritesOnly && !favourite) || !from) return []
        return [{ entry, bank: from, favourite }]
      })
  }, [catalog, bankById, query, group, bank, fitWithin, favouritesOnly, favourites])

  const total = useMemo(() => catalog?.search('', {}).length ?? 0, [catalog])
  const sizes = useMemo(() => {
    const counts = new Map<string, number>()
    const add = (key: string) => counts.set(key, (counts.get(key) ?? 0) + 1)
    for (const entry of catalog?.search('', {}) ?? []) {
      add(entry.bank)
      const owner = bankById.get(entry.bank)?.group
      if (owner) add(owner)
    }
    return counts
  }, [catalog, bankById])

  /** The bank's voices and bytes, fetched once. */
  const loadBank = useCallback(
    (id: string): Promise<LibraryBankResult> => {
      const cached = banks.current.get(id)
      if (cached) return cached
      const loading = (catalog ? Promise.resolve(catalog) : loadCatalog())
        .then((loaded) => loaded.loadBank(id, fetchRef.current))
        .then((result) => {
          if (!result.ok) banks.current.delete(id)
          return result
        })
      banks.current.set(id, loading)
      return loading
    },
    [catalog],
  )

  /** The catalog entry, bank and group for a voice id. */
  const find = useCallback(
    (id: LibraryVoiceId): OpenBase | undefined => {
      if (!catalog) return undefined
      const [bankId] = id.split(':')
      const from = bankById.get(bankId)
      const entry = from && catalog.search('', { bank: from.id }).find((item) => item.id === id)
      const owner = from && catalog.groups.find((item) => item.id === from.group)
      return entry && from && owner ? { entry, bank: from, group: owner } : undefined
    },
    [catalog, bankById],
  )

  const toggleFavourite = useCallback(
    async (id: LibraryVoiceId) => {
      const favourite = !favourites.has(id)
      try {
        await libraryFavourites.set(id, favourite)
      } catch (failure) {
        setError(toDeviceErrorCode(failure))
        return false
      }
      setError(null)
      setFavourites((current) => {
        const next = new Set(current)
        if (favourite) next.add(id)
        else next.delete(id)
        return next
      })
      return true
    },
    [favourites, libraryFavourites],
  )

  const openVoice = useCallback(
    async (id: LibraryVoiceId) => {
      wanted.current = id
      const base = find(id)
      if (!base) {
        setOpen(null)
        setError('library.unknown-voice')
        return
      }
      setOpen({ ...base, status: 'loading' })
      const result = await loadBank(base.bank.id)
      if (wanted.current !== id) return
      if (!result.ok) {
        const code = `library.${result.code}` as const
        setOpen({ ...base, status: 'error', code })
        setError(code)
        return
      }
      const voice = result.voices[base.entry.slot]
      const encoded = encodeVoice(voice)
      setOpen({
        ...base,
        status: 'ready',
        voice,
        voiceExportBlocked: encoded === 'library.out-of-range' ? encoded : null,
      })
      setError(null)
    },
    [find, loadBank],
  )

  const closeVoice = useCallback(() => {
    wanted.current = null
    setOpen(null)
  }, [])

  const exportVoice = useCallback(
    async (id: LibraryVoiceId): Promise<PatchLibraryExport> => {
      const fail = (code: PatchLibraryErrorCode): PatchLibraryExport => {
        setError(code)
        return { ok: false, code }
      }
      const base = find(id)
      if (!base) return fail('library.unknown-voice')
      const result = await loadBank(base.bank.id)
      if (!result.ok) return fail(`library.${result.code}`)
      const encoded = encodeVoice(result.voices[base.entry.slot])
      if (typeof encoded === 'string') return fail(encoded)
      setError(null)
      const fallback = `${base.bank.id}-${base.entry.slot + 1}`
      return { ok: true, bytes: encoded, fileName: syxFileName(base.entry.name, fallback) }
    },
    [find, loadBank],
  )

  const exportBank = useCallback(
    async (id: string): Promise<PatchLibraryExport> => {
      const from = bankById.get(id)
      const result = await loadBank(id)
      if (!result.ok) {
        const code = `library.${result.code}` as const
        setError(code)
        return { ok: false, code }
      }
      setError(null)
      return { ok: true, bytes: result.bytes, fileName: syxFileName(from?.name ?? '', id) }
    },
    [bankById, loadBank],
  )

  const setGroup = useCallback(
    (next: string | null) => {
      setGroupState(next)
      setBank((current) =>
        current !== null && next !== null && bankById.get(current)?.group !== next ? null : current,
      )
    },
    [bankById],
  )

  const actions = useMemo<PatchLibraryActions>(
    () => ({
      setQuery,
      setGroup,
      setBank,
      setFitWithin,
      setFavouritesOnly,
      toggleFavourite,
      openVoice,
      closeVoice,
      exportVoice,
      exportBank,
    }),
    [setGroup, toggleFavourite, openVoice, closeVoice, exportVoice, exportBank],
  )

  return {
    state: {
      status: catalog ? 'ready' : catalogFailed ? 'error' : 'loading',
      groups: catalog?.groups ?? [],
      banks: catalog?.banks ?? [],
      query,
      group,
      bank,
      fitWithin,
      favouritesOnly,
      results,
      total,
      sizes,
      favourites,
      open,
      error,
    },
    actions,
  }
}
