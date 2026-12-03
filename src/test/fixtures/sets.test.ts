import { describe, expect, it } from 'vitest'
import { validate } from '@/lib/card/validate'
import { MemoryCardStore } from '@/lib/card/memory-card-store'
import { readWavInfo } from '@/lib/wav/read'
import type { WavInfo } from '@/lib/wav/types'
import { MemorySampleLibrary } from '@/lib/workspace/memory-sample-library'
import { sha256Hex } from '@/lib/workspace/samples-shared'
import { typicalCard } from './cards'
import { cardInfo, emptySet, libraryFromCard, typicalSet } from './sets'

const bytesOf = (data: Uint8Array | string) =>
  typeof data === 'string' ? new TextEncoder().encode(data) : data

describe('Set fixtures', () => {
  it('emptySet has no slots, an empty kit and no files', () => {
    const set = emptySet()
    expect(set.info.slots).toEqual([])
    expect(set.info.kit).toHaveLength(13)
    expect(new Set(set.info.kit)).toEqual(new Set([65_535]))
    expect(set.files).toEqual({})
  })

  it('typicalSet matches the manifest on typicalCard()', async () => {
    const { set } = await typicalSet()
    expect(set.info).toEqual(cardInfo(typicalCard()))
    expect(set.origin).toEqual({ kind: 'card', cardLabel: 'typical' })
  })

  it('typicalSet().files covers every file its manifest uses, and nothing else', async () => {
    const { set, library } = await typicalSet()
    const used = set.info.slots.map((slot) => slot.file.toLowerCase())
    expect(Object.keys(set.files).sort()).toEqual([...new Set(used)].sort())
    for (const id of Object.values(set.files)) expect(await library.get(id)).toBeDefined()
  })

  it('maps each card path to a sample whose MD-7 copy is the card file', async () => {
    const card = typicalCard()
    const library = new MemorySampleLibrary()
    const files = await libraryFromCard(card, library)
    const wavs = card.files.filter(([path]) => path.endsWith('.wav'))
    expect(Object.keys(files)).toHaveLength(wavs.length)
    expect(files['kits/perc/cowbell.wav']).toBeDefined()
    for (const [path, data] of wavs) {
      const id = files[path.toLowerCase()]
      expect(await library.readMd7(id)).toEqual(bytesOf(data))
      expect((await library.get(id))?.md7.sha256).toBe(await sha256Hex(bytesOf(data)))
    }
  })

  it('typicalSet validates cleanly against its own card', async () => {
    const { set } = await typicalSet()
    const card = typicalCard()
    const store = new MemoryCardStore(card.files)
    const entries = []
    for await (const entry of store.walk()) entries.push(entry)
    const wav = new Map<string, WavInfo | null>()
    for (const [path, data] of card.files) {
      const read = readWavInfo(bytesOf(data))
      if (path.endsWith('.wav')) wav.set(path, read.status === 'ok' ? read.info : null)
    }
    const issues = validate(set.info, entries, wav)
    expect(issues.filter((issue) => issue.severity === 'error')).toEqual([])
  })
})
