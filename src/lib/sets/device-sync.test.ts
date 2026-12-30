/** Applying a set to the MD-7's card over a (fake) USB link: one sync, and only what changed. */
import { describe, expect, it, vi } from 'vitest'

import { DeviceCardStore } from '@/lib/card/adapters/device-card-store'
import { MemoryCardStore } from '@/lib/card/memory-card-store'
import { createFakeMd7 } from '@/lib/sysex/fake-md7'
import { sha256Sync } from '@/lib/sysex/sha256'
import { connectMd7 } from '@/lib/sysex/session'
import { typicalCard } from '@/test/fixtures/cards'
import { typicalSet } from '@/test/fixtures/sets'
import { md7Wav } from '@/test/fixtures/wav'
import { readWavInfo } from '@/lib/wav/read'

import { applyPlan, type ApplyProgress } from './apply'
import { importCard, knownSamples, librarySamples } from './import-card'
import { planApply, readCardState, renameSetPaths } from './plan-apply'

async function setup() {
  const { set, library } = await typicalSet()
  const files: Record<string, Uint8Array> = {}
  for (const [path, data] of typicalCard().files) {
    files[path] = typeof data === 'string' ? new TextEncoder().encode(data) : data
  }
  const fake = createFakeMd7({ delayMs: 0, files, hash: sha256Sync, strict: true })
  const session = await connectMd7(fake.transport)
  const store = await DeviceCardStore.open(session, { sha256: sha256Sync })
  return { set, library, fake, store }
}

describe('applying a set to the device card', () => {
  it('sends only what the card lacks, in one sync, and finds nothing left to send', async () => {
    const { set, library, fake, store } = await setup()
    const bytes = md7Wav(1000)
    const read = readWavInfo(bytes)
    if (read.status !== 'ok') throw new Error('bad fixture')
    const sample = await library.add({
      name: 'New',
      fileName: 'New.wav',
      original: bytes,
      originalInfo: read.info,
      md7: bytes,
      md7Info: read.info,
    })
    const slots = [...set.info.slots]
    slots[0] = { ...slots[0], file: 'New.wav', channels: 1, sample_rate_hz: 48_000, frames: 1000 }
    const changed = {
      ...set,
      info: { ...set.info, slots },
      files: { ...set.files, 'new.wav': sample.id },
    }

    const plan = await planApply(changed, await readCardState(store), library)
    expect(plan.writes.map((write) => write.path)).toEqual(['New.wav'])
    // Unchanged samples are matched by their hash on the device, not read back.
    expect(fake.requests.some((request) => request.command === 'hash')).toBe(true)
    expect(
      fake.requests.filter(
        (request) => request.command === 'read' && /\.wav$/i.test(request.data.path),
      ),
    ).toEqual([])

    const progress: ApplyProgress[] = []
    const bytesSeen: number[] = []
    await store.sync(
      () =>
        applyPlan(
          store,
          plan,
          (id) => library.readMd7(id),
          { removeUnused: false },
          (step) => progress.push(step),
        ),
      { onProgress: (done) => bytesSeen.push(done) },
    )
    expect(progress.at(-1)?.done).toBe(plan.totalBytes)
    expect(bytesSeen).toContain(bytes.length)
    expect(fake.requests.filter((request) => request.command === 'syncBegin')).toHaveLength(1)
    expect(fake.syncing).toBe(false)
    expect(fake.files.get('New.wav')).toEqual(bytes)
    expect(fake.files.has('load_info.json.tmp')).toBe(false)

    const moved = { ...changed, ...renameSetPaths(changed, plan.renames) }
    const again = await planApply(moved, await readCardState(store), library)
    expect(again.writes).toEqual([])
    expect(again.manifest).toBe('same')
  })
})

describe('importing from the device card', () => {
  it('reads no audio this browser already has, matched by the unit’s own hash', async () => {
    const { set, library, fake, store } = await setup()
    const card = await readCardState(store)
    const imported = await importCard(store, card.entries, set.info, library, {
      known: knownSamples(store, set.files, library),
    })
    expect(imported.set.files).toEqual(set.files)
    expect(imported.issues).toEqual([])
    expect(
      fake.requests.filter(
        (request) => request.command === 'read' && /\.wav$/i.test(request.data.path),
      ),
    ).toEqual([])
  })

  it('uses a sample converted to the card’s bytes, rather than adding it again', async () => {
    const { set, library, store } = await setup()
    const path = set.info.slots[0].file
    const id = set.files[path.toLowerCase()]
    const { name, md7 } = (await library.get(id))!
    const bytes = await library.readMd7(id)
    await library.remove(id)
    const converted = await library.add({
      name,
      fileName: `${name}.mp3`,
      original: new Uint8Array([1, 2, 3]),
      originalInfo: null,
      md7: bytes,
      md7Info: md7.info,
    })
    const known = await librarySamples(store, library)
    const { entries } = await readCardState(store)
    const imported = await importCard(store, entries, set.info, library, { known })
    expect(imported.set.files[path.toLowerCase()]).toBe(converted.id)
  })

  it('reads a file the unit will not hash', async () => {
    const { set, library, store } = await setup()
    vi.spyOn(store, 'hash').mockRejectedValue(new Error('refused'))
    const known = await librarySamples(store, library)
    const { entries } = await readCardState(store)
    const imported = await importCard(store, entries, set.info, library, { known })
    expect(imported.issues).toEqual([])
    expect(imported.set.files).toEqual(set.files)
  })

  it('leaves a card opened from a folder to be read', async () => {
    const { library } = await setup()
    expect(await librarySamples(new MemoryCardStore(typicalCard().files), library)).toBeUndefined()
  })
})
