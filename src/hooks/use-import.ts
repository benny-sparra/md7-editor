/**
 * The import queue (docs/v1-spec.md §5.2): each file is turned into an MD-7 WAV and stored in the
 * sample library, one at a time, with per-file status and errors. Also lists the library.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'

import { useDevice } from '@/lib/device/device-provider'
import { toDeviceErrorCode, type DeviceErrorCode } from '@/lib/device/errors'
import { convertToMd7, type ConvertOptions } from '@/lib/wav/convert'
import { md7Playable } from '@/lib/wav/md7-compat'
import { readWavInfo } from '@/lib/wav/read'
import type { WavInfo } from '@/lib/wav/types'
import type { LibrarySample, SampleQuery } from '@/lib/workspace/types'

/** A `File`, or anything shaped like one. */
export interface ImportSource {
  readonly name: string
  readonly type?: string
  arrayBuffer(): Promise<ArrayBuffer>
}

interface ImportOptions extends ConvertOptions {
  /**
   * Convert WAVs the MD-7 can already play too. Off by default: they are stored byte for byte
   * (v1-spec §5.2).
   */
  convertPlayable?: boolean
  tags?: string[]
}

interface ImportItem {
  id: number
  fileName: string
  status: 'queued' | 'converting' | 'storing' | 'done' | 'error'
  /** The original was stored as is, without converting. */
  copied?: boolean
  sample?: LibrarySample
  error?: DeviceErrorCode
}

export interface ImportState {
  items: ImportItem[]
  /** Finished (done or failed) and total items in the queue. */
  progress: { finished: number; total: number }
  busy: boolean
  /** Library samples matching `query`, newest first. */
  samples: LibrarySample[]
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
}

interface Job {
  id: number
  source: ImportSource
  options: ImportOptions
}

const stem = (fileName: string) => fileName.replace(/\.[^./]*$/, '') || fileName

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
  const [query, setQuery] = useState<SampleQuery>({})
  const [error, setError] = useState<DeviceErrorCode | null>(null)
  const queue = useRef<Job[]>([])
  const running = useRef(false)
  const nextId = useRef(0)
  const mounted = useRef(true)

  const refresh = useCallback(async () => {
    try {
      const list = await library.list(query)
      if (mounted.current) setSamples(list)
    } catch (failure) {
      if (mounted.current) setError(toDeviceErrorCode(failure))
    }
  }, [library, query])

  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
    }
  }, [])

  useEffect(() => {
    void refresh()
  }, [refresh])

  const patch = useCallback((id: number, change: Partial<ImportItem>) => {
    if (!mounted.current) return
    setItems((current) => current.map((item) => (item.id === id ? { ...item, ...change } : item)))
  }, [])

  const run = useCallback(async () => {
    if (running.current) return
    running.current = true
    for (let job = queue.current.shift(); job; job = queue.current.shift()) {
      const { id, source, options } = job
      patch(id, { status: 'converting' })
      try {
        const original = new Uint8Array(await source.arrayBuffer())
        const prepared = await prepare(original, options)
        if (!prepared.ok) {
          patch(id, { status: 'error', error: prepared.code })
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
          ...(options.tags ? { tags: options.tags } : {}),
        })
        patch(id, { status: 'done', sample })
      } catch (failure) {
        patch(id, { status: 'error', error: toDeviceErrorCode(failure) })
      }
    }
    running.current = false
    await refresh()
  }, [library, patch, refresh])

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
        })),
      ])
      void run()
    },
    [run],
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

  const finished = items.filter((item) => item.status === 'done' || item.status === 'error').length
  const actions = useMemo<ImportActions>(
    () => ({
      add,
      clearFinished: () =>
        setItems((current) =>
          current.filter((item) => item.status !== 'done' && item.status !== 'error'),
        ),
      setQuery: (next) => {
        setError(null)
        setQuery(next)
      },
      refresh,
      removeSample,
    }),
    [add, refresh, removeSample],
  )
  return {
    state: {
      items,
      progress: { finished, total: items.length },
      busy: finished < items.length,
      samples,
      query,
      error,
    },
    actions,
  }
}
