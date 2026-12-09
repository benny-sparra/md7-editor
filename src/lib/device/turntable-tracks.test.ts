import { describe, expect, it, vi } from 'vitest'

import type { CardEntry } from '@/lib/card/card-store'
import { MemoryCardStore } from '@/lib/card/memory-card-store'
import { planTurntableTracks, writeTurntableTracks } from '@/lib/device/turntable-tracks'

const file = (path: string): CardEntry => ({ path, kind: 'file', size: 4 })
const dir = (path: string): CardEntry => ({ path, kind: 'dir' })
const bytes = (id: string) => new TextEncoder().encode(id)

describe('planTurntableTracks', () => {
  it('puts tracks in the root under names the device can show', () => {
    const plan = planTurntableTracks(
      [file('load_info.json'), dir('samples'), file('samples/kick.wav')],
      [
        { id: 'a', name: 'Late Night Groove (Extended Mix).mp3' },
        { id: 'b', name: 'intro.wav' },
      ],
    )
    expect(plan).toEqual({
      tracks: [
        { id: 'a', path: 'Late Night Groov.wav' },
        { id: 'b', path: 'intro.wav' },
      ],
      left: [],
    })
  })

  it('never reuses a root name, ignoring case', () => {
    const plan = planTurntableTracks(
      [file('INTRO.WAV'), file('intro_2.wav')],
      [
        { id: 'a', name: 'intro.wav' },
        { id: 'b', name: 'intro.wav' },
      ],
    )
    expect(plan.tracks.map((track) => track.path)).toEqual(['intro_3.wav', 'intro_4.wav'])
  })

  it('leaves out what the 32-entry root listing would hide', () => {
    const root = [
      file('load_info.json'),
      file('notes.txt'),
      file('.hidden.wav'),
      dir('samples'),
      ...Array.from({ length: 29 }, (_, index) => file(`T${index}.wav`)),
    ]
    const plan = planTurntableTracks(root, [
      { id: 'a', name: 'one' },
      { id: 'b', name: 'two' },
      { id: 'c', name: 'three' },
    ])
    expect(plan.tracks.map((track) => track.id)).toEqual(['a', 'b'])
    expect(plan.left).toEqual(['c'])
  })

  it('takes hostile names apart into plain ones', () => {
    const plan = planTurntableTracks(
      [],
      [
        { id: 'a', name: '../../etc/passwd' },
        { id: 'b', name: 'C:\\track.wav' },
        { id: 'c', name: '\u0000' },
      ],
    )
    for (const { path } of plan.tracks) {
      expect(path).toMatch(/^[A-Za-z0-9 _-]+\.wav$/)
      expect(path.length).toBeLessThanOrEqual(20)
    }
  })
})

describe('writeTurntableTracks', () => {
  it('writes each track’s MD-7 WAV to the card root', async () => {
    const store = new MemoryCardStore([['load_info.json', '{}']])
    const written = vi.fn()
    const plan = await writeTurntableTracks(
      store,
      [{ id: 'a', name: 'Groove.wav' }],
      async (id) => bytes(id),
      written,
    )
    expect(plan.tracks).toEqual([{ id: 'a', path: 'Groove.wav' }])
    expect(await store.read('Groove.wav')).toEqual(bytes('a'))
    expect(written).toHaveBeenCalledWith({ id: 'a', path: 'Groove.wav' })
  })

  it('stops at the first failure, after reporting what it wrote', async () => {
    const store = new MemoryCardStore()
    const written = vi.fn()
    const read = vi.fn(async (id: string) => {
      if (id === 'b') throw new Error('gone')
      return bytes(id)
    })
    await expect(
      writeTurntableTracks(
        store,
        [
          { id: 'a', name: 'one' },
          { id: 'b', name: 'two' },
          { id: 'c', name: 'three' },
        ],
        read,
        written,
      ),
    ).rejects.toThrow('gone')
    expect(written).toHaveBeenCalledTimes(1)
    expect(await store.exists('three.wav')).toBe(false)
  })
})
