import { describe, expect, it } from 'vitest'

import { CardStoreError } from '@/lib/card/card-store'
import { MemoryCardStore } from '@/lib/card/memory-card-store'
import { MANIFEST_PATH, MANIFEST_TMP_PATH } from '@/lib/card/types'
import { typicalCard } from '@/test/fixtures/cards'
import { typicalSet } from '@/test/fixtures/sets'
import { md7Wav } from '@/test/fixtures/wav'
import { readWavInfo } from '@/lib/wav/read'
import type { MemorySampleLibrary } from '@/lib/workspace/memory-sample-library'

import { applyPlan, type ApplyProgress } from './apply'
import { SetSyncError } from './errors'
import { planApply, readCardState, renameSetPaths } from './plan-apply'
import type { SetRecord } from './types'

/** A card that refuses the `failOn`th write (1-based). */
class FailingCardStore extends MemoryCardStore {
  writes = 0
  failOn: number
  constructor(failOn: number) {
    super(typicalCard().files, { label: 'typical' })
    this.failOn = failOn
  }
  override async write(path: string, data: Uint8Array | string): Promise<void> {
    this.writes += 1
    if (this.writes === this.failOn) throw new CardStoreError('quota', path)
    return super.write(path, data)
  }
}

/** The typical Set with its first two slots swapped for two new samples. */
async function changedSet(): Promise<{ set: SetRecord; library: MemorySampleLibrary }> {
  const { set, library } = await typicalSet()
  const files = { ...set.files }
  const slots = [...set.info.slots]
  for (const index of [0, 1]) {
    const bytes = md7Wav(1000 + index)
    const read = readWavInfo(bytes)
    if (read.status !== 'ok') throw new Error('bad fixture')
    const sample = await library.add({
      name: `N${index}`,
      fileName: `N${index}.wav`,
      original: bytes,
      originalInfo: read.info,
      md7: bytes,
      md7Info: read.info,
    })
    const file = `new/N${index}.wav`
    delete files[slots[index].file.toLowerCase()]
    files[file.toLowerCase()] = sample.id
    slots[index] = {
      ...slots[index],
      file,
      channels: 1,
      sample_rate_hz: 48_000,
      frames: 1000 + index,
    }
  }
  return { set: { ...set, info: { ...set.info, slots }, files }, library }
}

const readManifest = async (store: MemoryCardStore) =>
  new TextDecoder().decode(await store.read(MANIFEST_PATH))

describe('applyPlan', () => {
  it('writes the WAVs and manifest so a new plan finds nothing to do', async () => {
    const { set, library } = await changedSet()
    const store = new MemoryCardStore(typicalCard().files, { label: 'typical' })
    const plan = await planApply(set, await readCardState(store), library)
    const progress: ApplyProgress[] = []
    await applyPlan(
      store,
      plan,
      (id) => library.readMd7(id),
      { removeUnused: false },
      (step) => progress.push(step),
    )
    expect(progress.map((step) => step.path)).toEqual([
      'N0.wav',
      'N1.wav',
      'SETS/set-typical.json',
      MANIFEST_PATH,
      'SETS/active',
    ])
    expect(progress.at(-1)).toEqual({
      done: plan.totalBytes,
      total: plan.totalBytes,
      path: 'SETS/active',
    })
    expect(await readManifest(store)).toBe(plan.manifestText)

    const moved = { ...set, ...renameSetPaths(set, plan.renames) }
    const after = await planApply(moved, await readCardState(store), library)
    expect(after.writes).toEqual([])
    expect(after.manifest).toBe('same')
    // The old files stay unless the user asks.
    expect(await store.exists(plan.removable[0])).toBe(true)
  })

  it('removes unused files only when asked, after the manifest', async () => {
    const { set, library } = await changedSet()
    const store = new MemoryCardStore(typicalCard().files, { label: 'typical' })
    const plan = await planApply(set, await readCardState(store), library)
    expect(plan.removable).toEqual(['kits/808/KICK.wav', 'kits/808/SNARE.wav'])
    await applyPlan(store, plan, (id) => library.readMd7(id), { removeUnused: true })
    for (const path of plan.removable) expect(await store.exists(path)).toBe(false)
    expect(await store.exists('kits/perc/COWBELL.wav')).toBe(true)
  })

  it('stops on a failed WAV write and leaves the old manifest on the card', async () => {
    const { set, library } = await changedSet()
    const store = new FailingCardStore(2)
    const before = await readManifest(store)
    const plan = await planApply(set, await readCardState(store), library)
    const error = await applyPlan(store, plan, (id) => library.readMd7(id), {
      removeUnused: true,
    }).catch((caught: unknown) => caught)
    expect(error).toBeInstanceOf(SetSyncError)
    expect(error).toMatchObject({ code: 'quota', step: 'wav', path: 'N1.wav' })
    expect(await readManifest(store)).toBe(before)
    expect(await store.exists(MANIFEST_TMP_PATH)).toBe(false)
    expect(await store.exists('kits/808/KICK.wav')).toBe(true)
  })

  it.each([
    [3, 'SETS/set-typical.json'],
    [4, MANIFEST_PATH],
  ])('reports failed save %i and keeps the old manifest', async (failOn, path) => {
    const { set, library } = await changedSet()
    const store = new FailingCardStore(failOn)
    const before = await readManifest(store)
    const plan = await planApply(set, await readCardState(store), library)
    await expect(
      applyPlan(store, plan, (id) => library.readMd7(id), { removeUnused: false }),
    ).rejects.toMatchObject({ code: 'quota', step: 'manifest', path })
    expect(await readManifest(store)).toBe(before)
  })

  it('reports a Library sample it cannot read', async () => {
    const { set, library } = await changedSet()
    const store = new MemoryCardStore(typicalCard().files)
    const plan = await planApply(set, await readCardState(store), library)
    await expect(
      applyPlan(store, plan, () => Promise.reject(new Error('gone')), { removeUnused: false }),
    ).rejects.toMatchObject({ code: 'sample-missing', step: 'wav', path: 'N0.wav' })
    await expect(
      applyPlan(store, plan, async () => new Uint8Array(3), { removeUnused: false }),
    ).rejects.toMatchObject({ code: 'sample-changed', step: 'wav', path: 'N0.wav' })
  })
})
