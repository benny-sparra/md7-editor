/**
 * The import queue (docs/v1-spec.md §5.2): each file is turned into an MD-7 WAV and stored in the
 * sample library, one at a time, with per-file status and errors. Also lists the library.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'

import { sameData } from '@/lib/same-data'
import { useDevice } from '@/lib/device/device-provider'
import { toDeviceErrorCode, type DeviceErrorCode } from '@/lib/device/errors'
import { convertToMd7, type ConvertOptions } from '@/lib/wav/convert'
import { md7Playable } from '@/lib/wav/md7-compat'
import { readWavInfo } from '@/lib/wav/read'
import type { MusicalKey, WavInfo } from '@/lib/wav/types'
import { changeSample } from '@/lib/workspace/change-sample'
import { importedMusic } from '@/lib/workspace/music'
import { suggestRole, suggestSampleRole } from '@/lib/workspace/roles'
import { folderTags } from '@/lib/workspace/sample-bundle'
import { matchesQuery, normaliseTags, sha256Hex, tagKey } from '@/lib/workspace/samples-shared'
import {
  countFacets,
  countKeys,
  countRoles,
  countTags,
  facetTags,
  removeTag,
  type KeyCount,
  type TagCount,
} from '@/lib/workspace/tags'
import type { LibrarySample, SampleFacet, SampleQuery, SampleRole } from '@/lib/workspace/types'

/** A `File`, or anything shaped like one. */
export interface ImportSource {
  readonly name: string
  readonly type?: string
  /** Where the file sat in a picked or dropped folder (`Kits/808/kick.wav`). */
  readonly path?: string
  arrayBuffer(): Promise<ArrayBuffer>
}

interface ImportOptions extends ConvertOptions {
  /**
   * Convert WAVs the MD-7 can already play too. Off by default: they are stored byte for byte
   * (v1-spec §5.2).
   */
  convertPlayable?: boolean
  /** Tags for every file in the batch. */
  tags?: string[]
  /** Also tag each file with the folders it sat in (`folderTags`). */
  folderTags?: boolean
  /**
   * Give each file the role its name or folders suggest (`suggestRole`, docs/plan/tagging.md §5).
   * A file already in the library gets one only if it has none.
   */
  suggestRoles?: boolean
  /** Told how each file ended, for a caller that must know, such as a recording not saved yet. */
  onSettled?: (result: ImportResult) => void
}

/** `sample` is the one in the library, whether this import made it or found it there. */
export type ImportResult = { sample: LibrarySample } | { error: DeviceErrorCode }

interface ImportItem {
  id: number
  fileName: string
  /** `duplicate`: the file was already in the library, so that sample was kept as it was. */
  status: 'queued' | 'converting' | 'storing' | 'done' | 'duplicate' | 'error'
  /** The original was stored as is, without converting. */
  copied?: boolean
  /** The tags this import gave the file. */
  tags: string[]
  /** The role this import gives the file, when `suggestRoles` is on and its name suggests one. */
  role?: SampleRole
  sample?: LibrarySample
  error?: DeviceErrorCode
}

export interface ImportState {
  items: ImportItem[]
  /** Finished (done or failed) and total items in the queue. */
  progress: { finished: number; total: number }
  busy: boolean
  /** How many samples the library holds, shown or not. */
  total: number
  /** Library samples matching `query`, in the library's order. */
  samples: LibrarySample[]
  /** Every tag in the library, shown or not, with how many samples carry it, sorted. */
  tags: TagCount[]
  /**
   * The same tags, each counted against the rest of `query` (`facetTags`): how many samples the
   * tag would leave if it alone changed.
   */
  facets: TagCount[]
  /** How many samples each role filter would leave, the rest of `query` kept (`countRoles`). */
  roles: Record<SampleRole | 'none', number>
  /** How many samples each facet would leave if turned on (`countFacets`). */
  facetCounts: Record<SampleFacet, number>
  /** Every key in the library, with how many samples it would leave (`countKeys`). */
  keys: KeyCount[]
  query: SampleQuery
  /** A failure listing or removing library samples. */
  error: DeviceErrorCode | null
}

export interface ImportActions {
  add: (files: Iterable<ImportSource>, options?: ImportOptions) => void
  /** Drops finished items from the queue. */
  clearFinished: () => void
  setQuery: (query: SampleQuery) => void
  refresh: () => Promise<void>
  removeSample: (id: string) => Promise<boolean>
  /** Removes each sample. Resolves to how many went; a failure stops there and sets `error`. */
  removeSamples: (ids: readonly string[]) => Promise<number>
  /**
   * Adds each tag in `text` (comma-separated, as `normaliseTags` reads it) to each sample, or takes
   * them off with `on` false. Resolves to how many samples changed; a failure stops there and sets
   * `error`.
   */
  tagSamples: (ids: readonly string[], text: string, on: boolean) => Promise<number>
  /**
   * Gives each sample `role`, or takes its role away with null. Resolves to how many changed; a
   * failure stops there and sets `error`.
   */
  setRole: (ids: readonly string[], role: SampleRole | null) => Promise<number>
  /**
   * Changes a sample's tempo or key, or takes it away with null. Resolves to whether it did; a
   * failure sets `error`.
   */
  setMusic: (id: string, change: MusicChange) => Promise<boolean>
  /**
   * Gives each sample without a role the one its name suggests (`suggestSampleRole`): those in
   * `ids`, or every sample in the library. Resolves to how many changed.
   */
  acceptSuggestedRoles: (ids?: readonly string[]) => Promise<number>
}

export interface MusicChange {
  bpm?: number | null
  key?: MusicalKey | null
}

interface Job {
  id: number
  source: ImportSource
  options: ImportOptions
}

const stem = (fileName: string) => fileName.replace(/\.[^./]*$/, '') || fileName

const isFinished = (status: ImportItem['status']) =>
  status === 'done' || status === 'duplicate' || status === 'error'

/** The role a file gets: the one its name or folders suggest, if the batch asks for it. */
const roleFor = (source: ImportSource, options: ImportOptions) =>
  options.suggestRoles ? suggestRole(stem(source.name), folderTags(source.path)) : undefined

/** The tags a file gets: the batch's, then the folders it sat in. */
const tagsFor = (source: ImportSource, options: ImportOptions) =>
  normaliseTags([...(options.tags ?? []), ...(options.folderTags ? folderTags(source.path) : [])])

type Prepared =
  | { ok: true; md7: Uint8Array; md7Info: WavInfo; originalInfo: WavInfo | null; copied: boolean }
  | { ok: false; code: DeviceErrorCode }

async function prepare(original: Uint8Array, options: ImportOptions): Promise<Prepared> {
  const header = readWavInfo(original, original.length)
  const originalInfo = header.status === 'ok' ? header.info : null
  if (originalInfo && md7Playable(originalInfo).ok && !options.convertPlayable) {
    return { ok: true, md7: original, md7Info: originalInfo, originalInfo, copied: true }
  }
  const converted = await convertToMd7(original.slice().buffer, options)
  if (converted.status === 'error') return { ok: false, code: `convert.${converted.code}` }
  return { ok: true, md7: converted.bytes, md7Info: converted.info, originalInfo, copied: false }
}

export function useImport(): { state: ImportState; actions: ImportActions } {
  const { library } = useDevice()
  const [items, setItems] = useState<ImportItem[]>([])
  const [samples, setSamples] = useState<LibrarySample[]>([])
  const [total, setTotal] = useState(0)
  const [tags, setTags] = useState<TagCount[]>([])
  const [facets, setFacets] = useState<TagCount[]>([])
  const [roles, setRoles] = useState(() => countRoles([], {}))
  const [facetCounts, setFacetCounts] = useState(() => countFacets([], {}))
  const [keys, setKeys] = useState<KeyCount[]>([])
  const [query, setQuery] = useState<SampleQuery>({})
  const [error, setError] = useState<DeviceErrorCode | null>(null)
  const queue = useRef<Job[]>([])
  const running = useRef(false)
  const nextId = useRef(0)
  const mounted = useRef(true)
  // The spelling the library already uses for each tag, by `tagKey`, so a tag given again in
  // another case takes the first spelling rather than starting a second one.
  const spellings = useRef(new Map<string, string>())

  // The query as last set, so an action started under an older one still lists the newest.
  const latestQuery = useRef(query)
  // Each refresh starts a new read; only the newest one is kept.
  const reads = useRef(0)
  const latestRead = useRef(Promise.resolve())

  const spell = useCallback((given: readonly string[]) => {
    const known = spellings.current
    return normaliseTags(given).map((tag) => {
      const key = tagKey(tag)
      if (!known.has(key)) known.set(key, tag)
      return known.get(key) ?? tag
    })
  }, [])

  const refresh = useCallback(() => {
    const read = ++reads.current
    const wanted = latestQuery.current
    const run = async (): Promise<void> => {
      try {
        const all = await library.list()
        // A superseded call settles with the newer one, so its caller sees current results.
        if (read !== reads.current) return latestRead.current
        if (!mounted.current) return
        const counted = countTags(all)
        spellings.current = new Map(counted.map(({ tag }) => [tagKey(tag), tag]))
        setSamples(all.filter((sample) => matchesQuery(sample, wanted)))
        setTotal(all.length)
        setTags(counted)
        setFacets(facetTags(all, wanted))
        setRoles(countRoles(all, wanted))
        setFacetCounts(countFacets(all, wanted))
        setKeys(countKeys(all, wanted))
      } catch (failure) {
        if (read !== reads.current) return latestRead.current
        if (mounted.current) setError(toDeviceErrorCode(failure))
      }
    }
    latestRead.current = run()
    return latestRead.current
  }, [library])

  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
    }
  }, [])

  useEffect(() => {
    void refresh()
  }, [query, refresh])

  const patch = useCallback((id: number, change: Partial<ImportItem>) => {
    if (!mounted.current) return
    setItems((current) => current.map((item) => (item.id === id ? { ...item, ...change } : item)))
  }, [])

  const run = useCallback(async () => {
    if (running.current) return
    running.current = true
    for (let job = queue.current.shift(); job; job = queue.current.shift()) {
      const { id, source, options } = job
      const fileTags = spell(tagsFor(source, options))
      const role = roleFor(source, options)
      patch(id, { status: 'converting' })
      const settle = (status: 'done' | 'duplicate', sample: LibrarySample) => {
        patch(id, { status, sample })
        options.onSettled?.({ sample })
      }
      const fail = (code: DeviceErrorCode) => {
        patch(id, { status: 'error', error: code })
        options.onSettled?.({ error: code })
      }
      try {
        const original = new Uint8Array(await source.arrayBuffer())
        // An imported sample's id is its original's hash (`SampleLibrary.add`), so a file already
        // in the library is found before spending time converting it.
        const existing = await library.get(await sha256Hex(original))
        if (existing) {
          const changed = await changeSample(library, existing.id, (sample) => {
            const merged = normaliseTags([...sample.tags, ...fileTags])
            const newRole = role && !sample.role ? { role } : {}
            // Only what's missing, so a tempo or key set by hand stays.
            const music = {
              ...importedMusic(original, stem(source.name), sample.md7.info),
              ...sample.music,
            }
            const newMusic = sameData(music, sample.music ?? {}) ? {} : { music }
            return merged.length > sample.tags.length || newRole.role || newMusic.music
              ? { tags: merged, ...newRole, ...newMusic }
              : null
          })
          settle('duplicate', changed ?? existing)
          continue
        }
        const prepared = await prepare(original, options)
        if (!prepared.ok) {
          fail(prepared.code)
          continue
        }
        patch(id, { status: 'storing', copied: prepared.copied })
        const sample = await library.add({
          name: stem(source.name),
          fileName: source.name,
          original,
          originalInfo: prepared.originalInfo,
          ...(source.type ? { mimeType: source.type } : {}),
          md7: prepared.md7,
          md7Info: prepared.md7Info,
          tags: fileTags,
          ...(role ? { role } : {}),
          music: importedMusic(original, stem(source.name), prepared.md7Info),
        })
        settle('done', sample)
      } catch (failure) {
        fail(toDeviceErrorCode(failure))
      }
    }
    running.current = false
    await refresh()
  }, [library, patch, refresh, spell])

  const add = useCallback(
    (files: Iterable<ImportSource>, options: ImportOptions = {}) => {
      const jobs = [...files].map((source) => ({ id: nextId.current++, source, options }))
      if (jobs.length === 0) return
      queue.current.push(...jobs)
      setItems((current) => [
        ...current,
        ...jobs.map(({ id, source }): ImportItem => ({
          id,
          fileName: source.name,
          status: 'queued',
          tags: spell(tagsFor(source, options)),
          ...(roleFor(source, options) ? { role: roleFor(source, options) } : {}),
        })),
      ])
      void run()
    },
    [run, spell],
  )

  const removeSample = useCallback(
    async (id: string) => {
      try {
        await library.remove(id)
      } catch (failure) {
        setError(toDeviceErrorCode(failure))
        return false
      }
      await refresh()
      return true
    },
    [library, refresh],
  )

  const removeSamples = useCallback(
    async (ids: readonly string[]) => {
      let removed = 0
      try {
        for (const id of ids) {
          await library.remove(id)
          removed++
        }
      } catch (failure) {
        setError(toDeviceErrorCode(failure))
      }
      await refresh()
      return removed
    },
    [library, refresh],
  )

  const tagSamples = useCallback(
    async (ids: readonly string[], text: string, on: boolean) => {
      const names = spell([text])
      if (names.length === 0) return 0
      let changed = 0
      try {
        for (const id of ids) {
          const updated = await changeSample(library, id, (sample) => {
            const next = on
              ? normaliseTags([...sample.tags, ...names])
              : names.reduce((left, name) => removeTag(left, name), sample.tags)
            return next.length === sample.tags.length ? null : { tags: next }
          })
          if (!updated) continue
          // The tray shows each import's sample, so it sees the new tags too.
          setItems((current) =>
            current.map((item) => (item.sample?.id === id ? { ...item, sample: updated } : item)),
          )
          changed++
        }
      } catch (failure) {
        setError(toDeviceErrorCode(failure))
      }
      await refresh()
      return changed
    },
    [library, refresh, spell],
  )

  const setRole = useCallback(
    async (ids: readonly string[], role: SampleRole | null) => {
      let changed = 0
      try {
        for (const id of ids) {
          const updated = await changeSample(library, id, (sample) =>
            (sample.role ?? null) === role ? null : { role },
          )
          if (updated) changed++
        }
      } catch (failure) {
        setError(toDeviceErrorCode(failure))
      }
      await refresh()
      return changed
    },
    [library, refresh],
  )

  const setMusic = useCallback(
    async (id: string, change: MusicChange) => {
      let changed = false
      try {
        const updated = await changeSample(library, id, (sample) => {
          const { bpm, key, ...rest } = { ...sample.music, ...change }
          return {
            music: { ...rest, ...(bpm == null ? {} : { bpm }), ...(key == null ? {} : { key }) },
          }
        })
        changed = updated !== undefined
      } catch (failure) {
        setError(toDeviceErrorCode(failure))
      }
      await refresh()
      return changed
    },
    [library, refresh],
  )

  const acceptSuggestedRoles = useCallback(
    async (ids?: readonly string[]) => {
      let changed = 0
      try {
        const wanted = ids && new Set(ids)
        for (const sample of await library.list()) {
          if (wanted && !wanted.has(sample.id)) continue
          if (!suggestSampleRole(sample)) continue
          // Asked again of the sample as it is by now, so a role set by hand meanwhile stays.
          const updated = await changeSample(library, sample.id, (now) => {
            const role = suggestSampleRole(now)
            return role ? { role } : null
          })
          if (updated) changed++
        }
      } catch (failure) {
        setError(toDeviceErrorCode(failure))
      }
      await refresh()
      return changed
    },
    [library, refresh],
  )

  const finished = items.filter((item) => isFinished(item.status)).length
  const actions = useMemo<ImportActions>(
    () => ({
      add,
      clearFinished: () =>
        setItems((current) => current.filter((item) => !isFinished(item.status))),
      setQuery: (next) => {
        setError(null)
        latestQuery.current = next
        setQuery(next)
      },
      refresh,
      removeSample,
      removeSamples,
      tagSamples,
      setRole,
      setMusic,
      acceptSuggestedRoles,
    }),
    [
      add,
      refresh,
      removeSample,
      removeSamples,
      tagSamples,
      setRole,
      setMusic,
      acceptSuggestedRoles,
    ],
  )
  return {
    state: {
      items,
      progress: { finished, total: items.length },
      busy: finished < items.length,
      total,
      samples,
      tags,
      facets,
      roles,
      facetCounts,
      keys,
      query,
      error,
    },
    actions,
  }
}
