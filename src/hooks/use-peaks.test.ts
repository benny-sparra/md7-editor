import { renderHook, waitFor } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'

import type { SlotRecord } from '@/lib/card/types'
import { readWavInfo } from '@/lib/wav/read'
import { md7Wav } from '@/test/fixtures/wav'
import { useTilePeaks } from './use-peaks'
import type { SetController } from './use-set'

const bytes = md7Wav(480)
const header = readWavInfo(bytes, bytes.length)
const wav = header.status === 'ok' ? header.info : null

const tile = (file: string) => ({ file }) as SlotRecord
const setOf = (read: (path: string) => Promise<Uint8Array>, files: Record<string, string>) =>
  ({ state: { source: { read }, files } }) as unknown as SetController

describe('useTilePeaks', () => {
  it('reads the tiles one at a time, and a sample already drawn not again', async () => {
    let open = 0
    let most = 0
    const read = vi.fn(async () => {
      most = Math.max(most, ++open)
      await Promise.resolve()
      open--
      return bytes
    })
    const set = setOf(read, { 'a.wav': 'a', 'b.wav': 'b' })
    const both = renderHook(() => [
      useTilePeaks(set, tile('a.wav'), wav, 4),
      useTilePeaks(set, tile('b.wav'), wav, 4),
    ])
    await waitFor(() => expect(both.result.current.every(({ peaks }) => peaks)).toBe(true))
    expect(read).toHaveBeenCalledTimes(2)
    expect(most).toBe(1)

    both.unmount()
    const again = renderHook(() => useTilePeaks(set, tile('A.wav'), wav, 4))
    expect(again.result.current.peaks?.max).toHaveLength(4)
    expect(read).toHaveBeenCalledTimes(2)
  })

  it('says a file that can’t be read failed, and still draws the next', async () => {
    const read = vi.fn((path: string) =>
      path === 'gone.wav' ? Promise.reject(new Error('gone')) : Promise.resolve(bytes),
    )
    const set = setOf(read, { 'gone.wav': 'gone', 'here.wav': 'here' })
    const { result } = renderHook(() => [
      useTilePeaks(set, tile('gone.wav'), wav, 4),
      useTilePeaks(set, tile('here.wav'), wav, 4),
      useTilePeaks(set, tile('unbound.wav'), wav, 4),
    ])
    expect(result.current[2]!.failed).toBe(true)
    await waitFor(() => expect(result.current[1]!.peaks).not.toBeNull())
    expect(result.current[0]).toEqual({ peaks: null, failed: true })
  })
})
