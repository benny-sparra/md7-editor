import { act, renderHook, waitFor } from '@testing-library/react'
import { unzipSync } from 'fflate'
import { describe, expect, it, vi } from 'vitest'

import { FsaCardStore } from '@/lib/card/adapters/fsa-card-store'
import { FakeFileSystem } from '@/lib/card/adapters/test/fake-fs-handle'
import { CardStoreError, type CardStore } from '@/lib/card/card-store'
import { MemoryCardStore } from '@/lib/card/memory-card-store'
import { assignSlot, clearKitKey } from '@/lib/card/model'
import { emptyLoadInfo } from '@/lib/card/parse'
import { serialiseLoadInfo } from '@/lib/card/serialise'
import { MANIFEST_PATH, MANIFEST_TMP_PATH, type LoadInfo } from '@/lib/card/types'
import type { SetRecord } from '@/lib/sets/types'
import { readWavInfo } from '@/lib/wav/read'
import { sha256Hex } from '@/lib/workspace/samples-shared'
import {
  brokenCard,
  emptyCard,
  firmwareExampleCard,
  typicalCard,
  type CardFixture,
} from '@/test/fixtures/cards'
import { cardInfo, emptySet, libraryFromCard, typicalSet } from '@/test/fixtures/sets'
import { md7Wav } from '@/test/fixtures/wav'
import { fakeDevice, withDevice, type FakeDevice } from './test/fake-device'
import { useCard, type CardController, type SetPlan } from './use-card'

const memoryCard = (fixture: CardFixture, label = 'MD7') =>
  new MemoryCardStore(fixture.files, { label })

/** `wav` with a `JUNK` chunk of `size` bytes before its `fmt ` chunk. */
function withJunkChunk(wav: Uint8Array, size: number): Uint8Array {
  const out = new Uint8Array(wav.length + 8 + size)
  out.set(wav.subarray(0, 12))
  out.set(new TextEncoder().encode('JUNK'), 12)
  const view = new DataView(out.buffer)
  view.setUint32(16, size, true)
  out.set(wav.subarray(12), 20 + size)
  view.setUint32(4, out.length - 8, true)
  return out
}

/**
 * A Set holding `fixture`'s manifest, changed by `change`, with its WAVs in the device's Library,
 * saved to the device's Set store.
 */
async function storedSet(
  device: FakeDevice,
  fixture: CardFixture,
  change: (info: LoadInfo) => LoadInfo = (info) => clearKitKey(info, 0),
): Promise<SetRecord> {
  const all = await libraryFromCard(fixture, device.library)
  const info = change(cardInfo(fixture))
  const files: Record<string, string> = {}
  for (const { file } of info.slots) {
    if (all[file.toLowerCase()]) files[file.toLowerCase()] = all[file.toLowerCase()]
  }
  const set: SetRecord = { ...emptySet({ id: `set-${fixture.name}` }), info, files }
  await device.sets.put(set)
  return set
}

async function planAndApply(
  result: { current: CardController },
  set: SetRecord,
  options = { removeUnused: false },
) {
  let plan: SetPlan | null = null
  await act(async () => {
    plan = await result.current.actions.plan(set)
  })
  let applied = false
  if (plan) {
    await act(async () => {
      applied = await result.current.actions.apply(plan!, options)
    })
  }
  return { plan: plan as SetPlan | null, applied }
}

async function addSample(device: FakeDevice, name: string, bytes: Uint8Array) {
  const read = readWavInfo(bytes)
  if (read.status !== 'ok') throw new Error('bad fixture')
  return device.library.add({
    name,
    fileName: `${name}.wav`,
    original: bytes,
    originalInfo: read.info,
    md7: bytes,
    md7Info: read.info,
  })
}

function renderCard(card: CardStore | null = null) {
  const device = fakeDevice({ card })
  const hook = renderHook(() => useCard(), { wrapper: withDevice(device) })
  return { device, ...hook }
}

async function openCard(card: CardStore | null) {
  const rendered = renderCard(card)
  let opened = false
  await act(async () => {
    opened = await rendered.result.current.actions.open()
  })
  await waitFor(() => expect(rendered.result.current.state.probing).toBe(0))
  return { ...rendered, opened }
}

describe('useCard', () => {
  it('starts closed with an empty manifest', () => {
    const { result } = renderCard()
    expect(result.current.state).toMatchObject({
      status: 'closed',
      store: null,
      label: null,
      busy: null,
      matchedSetId: null,
      issues: [],
    })
    expect(result.current.state.info.kit).toHaveLength(13)
  })

  it('opens a card, loads the manifest and probes the slot files', async () => {
    const { result, opened } = await openCard(memoryCard(typicalCard(), 'SDCARD'))
    const { state } = result.current
    expect(opened).toBe(true)
    expect(state.status).toBe('ready')
    expect(state.label).toBe('SDCARD')
    expect(state.writable).toBe(true)
    expect(state.info.slots).toHaveLength(9)
    expect(state.manifestText).toContain('"version"')
    // Every slot file is probed; the unassigned COWBELL is left until asked for.
    expect(state.wav.size).toBe(9)
    expect(state.wav.get('loops/BREAK_96.wav')).toMatchObject({ channels: 2, sampleRate: 44_100 })
    expect(state.wav.has('kits/perc/COWBELL.wav')).toBe(false)
    expect(state.issues.filter((issue) => issue.severity === 'error')).toEqual([])
  })

  it('treats a card without a manifest as an empty one', async () => {
    const { result } = await openCard(memoryCard(emptyCard()))
    expect(result.current.state).toMatchObject({ status: 'ready', manifestText: null })
    expect(result.current.state.info.slots).toEqual([])
  })

  it('reports parse and validation issues as codes', async () => {
    const fixture = brokenCard()
    const { result } = await openCard(memoryCard(fixture))
    const codes = new Set(result.current.state.issues.map((issue) => issue.code))
    expect(codes).toContain('slot.duplicate')
    expect(codes).toContain('wav.extensible')
    expect(codes).toContain('manifest.tmp-present')
  })

  it('probes other files lazily, with range reads', async () => {
    const store = memoryCard(typicalCard())
    const ranges: number[] = []
    const readRange = store.readRange.bind(store)
    store.readRange = (path, offset, length) => {
      ranges.push(length)
      return readRange(path, offset, length)
    }
    const { result } = await openCard(store)
    ranges.length = 0
    let found = new Map()
    await act(async () => {
      found = new Map(await result.current.actions.probe(['kits/perc/COWBELL.wav']))
    })
    expect(found.get('kits/perc/COWBELL.wav')).toMatchObject({ frames: 12_000 })
    expect(result.current.state.wav.has('kits/perc/COWBELL.wav')).toBe(true)
    expect(ranges).toEqual([64 * 1024])
    // Already read: no second read.
    await act(() => result.current.actions.probe(['kits/perc/COWBELL.wav']))
    expect(ranges).toHaveLength(1)
  })

  it('reads further when a header needs more than the first range', async () => {
    const big = withJunkChunk(md7Wav(10), 100_000)
    const { result } = await openCard(memoryCard({ name: 'big', files: [['BIG.wav', big]] }))
    let found = new Map()
    await act(async () => {
      found = new Map(await result.current.actions.probe(['BIG.wav']))
    })
    expect(found.get('BIG.wav')).toMatchObject({ frames: 10 })
  })

  it('records unreadable files as null', async () => {
    const card = memoryCard({ name: 'junk', files: [['NOISE.wav', 'not a wav']] })
    const { result } = await openCard(card)
    await act(() => result.current.actions.probe(['NOISE.wav']))
    expect(result.current.state.wav.get('NOISE.wav')).toBeNull()
  })

  describe('applying a Set', () => {
    it.each([MANIFEST_PATH, 'Load_Info.json'])(
      'backs up and snapshots a card whose manifest is %s, leaving one manifest',
      async (name) => {
        const fixture = typicalCard()
        const files = fixture.files.map(([path, data]): [string, typeof data] => [
          path === MANIFEST_PATH ? name : path,
          data,
        ])
        const store = memoryCard({ ...fixture, files }, 'SDCARD')
        const { result, device } = await openCard(store)
        expect(result.current.state.info.slots).toHaveLength(9)
        const set = await storedSet(device, fixture)
        const { applied } = await planAndApply(result, set)

        expect(applied).toBe(true)
        expect(device.downloads).toHaveLength(1)
        expect(Object.keys(unzipSync(device.downloads[0].bytes))).toContain(name)
        expect(await device.snapshots.list('SDCARD')).toHaveLength(1)
        const manifests = (await store.list()).filter((entry) => /^load_info/i.test(entry.path))
        expect(manifests.map((entry) => entry.path)).toEqual([name])
      },
    )

    it('backs up an oversized manifest without reading it to open or plan', async () => {
      const oversized = ' '.repeat(65_537)
      const store = memoryCard({ name: 'big', files: [[MANIFEST_PATH, oversized]] }, 'SDCARD')
      const read = vi.spyOn(store, 'read')
      const { result, device } = await openCard(store)
      expect(result.current.state.issues).toContainEqual(
        expect.objectContaining({
          code: 'manifest.too-large',
          data: { limit: 65_536, actual: 65_537 },
        }),
      )
      expect(result.current.state.manifestText).toBe('')
      const set = await storedSet(device, typicalCard(), () => emptyLoadInfo())
      await act(async () => {
        await result.current.actions.plan(set)
      })
      expect(read).not.toHaveBeenCalledWith(MANIFEST_PATH)

      const { applied } = await planAndApply(result, set)
      expect(applied).toBe(true)
      expect(unzipSync(device.downloads[0].bytes)[MANIFEST_PATH]).toHaveLength(65_537)
      // There is no text to undo to; the zip holds the file.
      expect(device.snapshots.items).toEqual([])
    })

    it('writes the manifest through the temp file, keeping the old one first', async () => {
      const store = memoryCard(typicalCard(), 'SDCARD')
      const { result, device } = await openCard(store)
      const original = result.current.state.manifestText
      const set = await storedSet(device, typicalCard())
      const { plan, applied } = await planAndApply(result, set)
      expect(plan).toMatchObject({ setId: set.id, cardLabel: 'SDCARD', manifest: 'changed' })
      expect(plan?.writes).toEqual([])
      expect(applied).toBe(true)
      const written = new TextDecoder().decode(await store.read(MANIFEST_PATH))
      expect(written).toBe(serialiseLoadInfo(set.info))
      expect(await store.exists(MANIFEST_TMP_PATH)).toBe(false)
      // The card view reloads: the manifest on it is the Set's now.
      expect(result.current.state).toMatchObject({
        manifestText: written,
        busy: null,
        progress: null,
        error: null,
        matchedSetId: set.id,
      })
      expect(device.snapshots.items).toEqual([
        { cardLabel: 'SDCARD', takenAt: expect.any(Number), manifestText: original },
      ])
      expect(result.current.state.backup?.manifestText).toBe(original)
      expect((await device.sets.get(set.id))?.applied).toEqual({
        cardLabel: 'SDCARD',
        at: expect.any(Number),
        manifestHash: plan?.manifestHash,
      })

      // Only the first apply keeps the old manifest.
      const again = await storedSet(device, typicalCard(), (info) => clearKitKey(info, 1))
      await planAndApply(result, again)
      expect(device.snapshots.items).toHaveLength(1)
    })

    it('writes the WAVs a Set adds and reports progress', async () => {
      const store = memoryCard(typicalCard())
      const { result, device } = await openCard(store)
      const bytes = md7Wav(480)
      const sample = await addSample(device, 'NEW', bytes)
      const set = await storedSet(device, typicalCard(), (info) =>
        assignSlot(info, 300, 'samples/NEW.wav', sample.md7.info),
      )
      await device.sets.put({ ...set, files: { ...set.files, 'samples/new.wav': sample.id } })
      await device.sampleFavourites.set('samples/NEW.wav', true)
      const { plan } = await planAndApply(result, (await device.sets.get(set.id))!)
      expect(plan?.writes).toEqual([{ path: 'NEW.wav', sampleId: sample.id, bytes: bytes.length }])
      expect(await store.read('NEW.wav')).toEqual(bytes)
      expect(await device.sampleFavourites.all()).toContain('new.wav')
      expect(result.current.state.entries.map((entry) => entry.path)).toContain('NEW.wav')
      // The Set now names the sample where the card has it.
      const stored = (await device.sets.get(set.id))!
      expect(stored.files['new.wav']).toBe(sample.id)
      expect(stored.info.slots.find((record) => record.slot === 300)?.file).toBe('NEW.wav')
    })

    it('keeps the hashes the plan worked out for samples stored without one', async () => {
      const { result, device } = await openCard(memoryCard(typicalCard()))
      const set = await storedSet(device, typicalCard())
      const get = device.library.get.bind(device.library)
      // Samples from before `md7.sha256` existed, which the plan hashes itself.
      vi.spyOn(device.library, 'get').mockImplementation(async (id) => {
        const sample = await get(id)
        if (sample) delete sample.md7.sha256
        return sample
      })
      const fill = vi.spyOn(device.library, 'fillMd7Hash')
      const { plan } = await planAndApply(result, set)
      expect(Object.keys(plan?.filledHashes ?? {})).toHaveLength(9)
      expect(fill).toHaveBeenCalledTimes(9)
      for (const [id, hash] of Object.entries(plan!.filledHashes)) {
        expect(fill).toHaveBeenCalledWith(id, hash)
      }
    })

    it('plans nothing more once applied', async () => {
      const store = memoryCard(typicalCard())
      const { result, device } = await openCard(store)
      const set = await storedSet(device, typicalCard())
      await planAndApply(result, set)
      let plan: SetPlan | null = null
      await act(async () => {
        plan = await result.current.actions.plan((await device.sets.get(set.id))!)
      })
      expect(plan).toMatchObject({ writes: [], manifest: 'same', totalBytes: 0, drift: 'none' })
    })

    it('saves no snapshot for a card that had no manifest', async () => {
      const store = memoryCard(emptyCard())
      const { result, device } = await openCard(store)
      const set = emptySet()
      await device.sets.put(set)
      await planAndApply(result, set)
      expect(await store.exists(MANIFEST_PATH)).toBe(true)
      expect(device.snapshots.items).toEqual([])
      expect(result.current.state.entries.map((entry) => entry.path)).toEqual([
        'SETS',
        'SETS/set-empty.json',
        'SETS/active',
        MANIFEST_PATH,
      ])
    })

    it('refuses a plan made for another card', async () => {
      const { result, device } = await openCard(memoryCard(typicalCard(), 'A'))
      const set = await storedSet(device, typicalCard())
      let plan: SetPlan | null = null
      await act(async () => {
        plan = await result.current.actions.plan(set)
      })
      let applied = true
      await act(async () => {
        applied = await result.current.actions.apply(
          { ...plan!, cardLabel: 'B' },
          { removeUnused: false },
        )
      })
      expect(applied).toBe(false)
      expect(device.snapshots.items).toEqual([])
      expect(result.current.state.error).toEqual({ action: 'apply', code: 'card.changed' })
    })

    it('says the card is busy when asked to apply, plan or import during an apply', async () => {
      const card = memoryCard(typicalCard())
      const { result, device } = await openCard(card)
      const set = await storedSet(device, typicalCard())
      let plan: SetPlan | null = null
      await act(async () => {
        plan = await result.current.actions.plan(set)
      })
      // Hold the first write, so the apply stays running while the others are asked for.
      let release = () => {}
      const held = new Promise<void>((resolve) => (release = resolve))
      const write = card.write.bind(card)
      vi.spyOn(card, 'write').mockImplementation(async (...args) => {
        await held
        return write(...args)
      })
      let first: Promise<boolean> = Promise.resolve(false)
      await act(async () => {
        first = result.current.actions.apply(plan!, { removeUnused: false })
      })
      await waitFor(() => expect(result.current.state.busy).toBe('applying'))

      const errors: unknown[] = []
      let applied = true
      await act(async () => {
        applied = await result.current.actions.apply(plan!, { removeUnused: false })
      })
      errors.push(result.current.state.error)
      let planned: SetPlan | null = plan
      await act(async () => {
        planned = await result.current.actions.plan(set)
      })
      errors.push(result.current.state.error)
      let imported: unknown = {}
      await act(async () => {
        imported = await result.current.actions.importAsSet()
      })
      errors.push(result.current.state.error)

      expect([applied, planned, imported]).toEqual([false, null, null])
      expect(errors).toEqual([
        { action: 'apply', code: 'card.busy' },
        { action: 'plan', code: 'card.busy' },
        { action: 'import', code: 'card.busy' },
      ])
      release()
      await act(async () => {
        expect(await first).toBe(true)
      })
    })
  })

  describe('backup zip', () => {
    const unzip = (bytes: Uint8Array) => unzipSync(bytes)

    it('downloads the card as it was before the first apply, once per session', async () => {
      const store = memoryCard(firmwareExampleCard(), 'SDCARD')
      const { result, device } = await openCard(store)
      const original = result.current.state.manifestText
      await planAndApply(result, await storedSet(device, firmwareExampleCard()))

      expect(device.downloads).toHaveLength(1)
      const [download] = device.downloads
      expect(download.type).toBe('application/zip')
      expect(download.fileName).toMatch(/^SDCARD-backup-\d{4}-\d{2}-\d{2}-\d{4}\.zip$/)
      const files = unzip(download.bytes)
      expect(Object.keys(files).sort()).toEqual(
        [MANIFEST_PATH, 'MIC_TAKE_03.WAV', 'kits/808/KICK_808.wav'].sort(),
      )
      expect(new TextDecoder().decode(files[MANIFEST_PATH])).toBe(original)
      expect(result.current.state.backupZip).toEqual({
        fileName: download.fileName,
        takenAt: expect.any(Number),
      })

      const again = await storedSet(device, firmwareExampleCard(), (info) => clearKitKey(info, 1))
      await planAndApply(result, again)
      expect(device.downloads).toHaveLength(1)
    })

    it('downloads before a stale temp manifest is removed', async () => {
      const store = memoryCard({
        name: 'tmp',
        files: [...firmwareExampleCard().files, [MANIFEST_TMP_PATH, '{}']],
      })
      const { result, device } = await openCard(store)
      await act(() => result.current.actions.removeStaleTemp())
      expect(device.downloads).toHaveLength(1)
      expect(Object.keys(unzip(device.downloads[0].bytes))).not.toContain(MANIFEST_TMP_PATH)
    })

    it('downloads nothing for a card with no manifest', async () => {
      const { result, device } = await openCard(memoryCard(emptyCard()))
      const set = emptySet()
      await device.sets.put(set)
      await planAndApply(result, set)
      expect(device.downloads).toEqual([])
      expect(result.current.state.backupZip).toBeNull()
    })

    it('takes a new zip when the card is opened again', async () => {
      const store = memoryCard(typicalCard())
      const { result, device } = await openCard(store)
      await planAndApply(result, await storedSet(device, typicalCard()))
      await act(() => result.current.actions.open())
      expect(result.current.state.backupZip).toBeNull()
      const again = await storedSet(device, typicalCard(), (info) => clearKitKey(info, 1))
      await planAndApply(result, again)
      expect(device.downloads).toHaveLength(2)
    })

    it('writes nothing when the card cannot be read for the zip, and tries again', async () => {
      const fs = new FakeFileSystem(typicalCard().files)
      const { result, device } = await openCard(await FsaCardStore.open(fs.root))
      const before = fs.peek(MANIFEST_PATH)
      const set = await storedSet(device, typicalCard())
      let plan: SetPlan | null = null
      await act(async () => {
        plan = await result.current.actions.plan(set)
      })
      fs.fail('getFile', 'NotFoundError')
      let applied = true
      await act(async () => {
        applied = await result.current.actions.apply(plan!, { removeUnused: false })
      })
      expect(applied).toBe(false)
      expect(result.current.state.error).toEqual({ action: 'backup', code: 'card.not-found' })
      expect(result.current.state).toMatchObject({ busy: null, backup: null })
      expect(fs.peek(MANIFEST_PATH)).toBe(before)
      expect(device.snapshots.items).toEqual([])
      expect(device.downloads).toEqual([])
      expect((await device.sets.get(set.id))?.applied).toBeUndefined()

      fs.clearFailures()
      await act(async () => {
        applied = await result.current.actions.apply(plan!, { removeUnused: false })
      })
      expect(applied).toBe(true)
      expect(device.downloads).toHaveLength(1)
    })
  })

  describe('Sets and the card', () => {
    it('makes the Set whose last apply matches the card active on open', async () => {
      const card = typicalCard()
      const store = memoryCard(card, 'SDCARD')
      const device = fakeDevice({ card: store })
      const manifestHash = await sha256Hex(
        new TextDecoder().decode(await store.read(MANIFEST_PATH)),
      )
      const { set } = await typicalSet(device.library)
      await device.sets.put({ ...set, applied: { cardLabel: 'OTHER', at: 1, manifestHash } })
      await device.sets.put({
        ...set,
        id: 'set-match',
        applied: { cardLabel: 'SDCARD', at: 0, manifestHash },
      })
      await device.sets.put({
        ...emptySet(),
        applied: { cardLabel: 'SDCARD', at: 2, manifestHash: 'x' },
      })
      const link = { select: vi.fn(), add: vi.fn(async () => true) }
      const { result } = renderHook(() => useCard(link), { wrapper: withDevice(device) })
      await act(() => result.current.actions.open())
      expect(result.current.state.matchedSetId).toBe('set-match')
      expect(link.select).toHaveBeenCalledWith('set-match')
    })

    it('leaves the active Set alone when nothing matches', async () => {
      const device = fakeDevice({ card: memoryCard(typicalCard()) })
      await device.sets.put(emptySet())
      const link = { select: vi.fn(), add: vi.fn(async () => true) }
      const { result } = renderHook(() => useCard(link), { wrapper: withDevice(device) })
      await act(() => result.current.actions.open())
      expect(result.current.state.matchedSetId).toBeNull()
      expect(link.select).not.toHaveBeenCalled()
    })

    it('imports the card as a Set that matches it', async () => {
      const store = memoryCard(typicalCard(), 'SDCARD')
      const device = fakeDevice({ card: store })
      const link = {
        select: vi.fn(),
        add: vi.fn((set: SetRecord) => device.sets.put(set).then(() => true)),
      }
      const { result } = renderHook(() => useCard(link), { wrapper: withDevice(device) })
      await act(() => result.current.actions.open())
      let imported: Awaited<ReturnType<typeof result.current.actions.importAsSet>> = null
      await act(async () => {
        imported = await result.current.actions.importAsSet('Live')
      })
      expect(imported).toEqual({ setId: expect.any(String), issues: [] })
      const set = await device.sets.get(imported!.setId)
      expect(set).toMatchObject({
        name: 'Live',
        origin: { kind: 'card', cardLabel: 'SDCARD' },
        applied: { cardLabel: 'SDCARD' },
      })
      expect(Object.keys(set!.files)).toHaveLength(9)
      expect(link.add).toHaveBeenCalledWith(set)
      expect(result.current.state.matchedSetId).toBe(set!.id)

      // Opening the card again finds it.
      link.select.mockClear()
      await act(() => result.current.actions.open())
      expect(link.select).toHaveBeenCalledWith(set!.id)
    })
  })

  it('hands a card file to the import queue, read only when it is imported', async () => {
    const card = memoryCard(typicalCard())
    expect(renderCard().result.current.actions.fileSource('MIC_TAKE_01.WAV')).toBeNull()
    const { result } = await openCard(card)
    const bytes = md7Wav(64)
    await card.write('MIC_TAKE_01.WAV', bytes)
    const read = vi.spyOn(card, 'read')
    const source = result.current.actions.fileSource('MIC_TAKE_01.WAV')
    expect(source?.name).toBe('MIC_TAKE_01.WAV')
    expect(read).not.toHaveBeenCalled()
    expect(new Uint8Array(await source!.arrayBuffer())).toEqual(bytes)
  })

  it('rescans the card', async () => {
    const store = memoryCard(typicalCard())
    const { result } = await openCard(store)
    await store.write('NEW.wav', md7Wav(10))
    await store.remove('kits/808/KICK.wav')
    await act(() => result.current.actions.rescan())
    const paths = result.current.state.entries.map((entry) => entry.path)
    expect(paths).toContain('NEW.wav')
    expect(result.current.state.wav.has('kits/808/KICK.wav')).toBe(false)
    expect(result.current.state.issues.map((issue) => issue.code)).toContain('slot.file-missing')
  })

  it('removes a stale temp manifest', async () => {
    const store = memoryCard({ name: 'tmp', files: [[MANIFEST_TMP_PATH, '{}']] })
    const { result } = await openCard(store)
    expect(result.current.state.issues.map((issue) => issue.code)).toContain('manifest.tmp-present')
    await act(() => result.current.actions.removeStaleTemp())
    expect(await store.exists(MANIFEST_TMP_PATH)).toBe(false)
    expect(result.current.state.issues).toEqual([])
  })

  it('closes the card', async () => {
    const { result } = await openCard(memoryCard(typicalCard()))
    act(() => result.current.actions.close())
    expect(result.current.state).toMatchObject({ status: 'closed', store: null, entries: [] })
  })

  it('stays closed when the picker is cancelled', async () => {
    const { result, opened } = await openCard(null)
    expect(opened).toBe(false)
    expect(result.current.state).toMatchObject({ status: 'closed', error: null })
  })

  describe('errors', () => {
    it('reports permission denied by the picker', async () => {
      const { result, device } = renderCard()
      device.card = new CardStoreError('not-allowed')
      await act(() => result.current.actions.open())
      expect(result.current.state).toMatchObject({
        status: 'closed',
        error: { action: 'open', code: 'card.not-allowed' },
      })
      act(() => result.current.actions.clearError())
      expect(result.current.state.error).toBeNull()
    })

    it('opens a card without write permission read-only, and refuses to apply', async () => {
      const fs = new FakeFileSystem(typicalCard().files, { permission: 'denied' })
      const { result, device } = await openCard(await FsaCardStore.open(fs.root))
      expect(result.current.state.writable).toBe(false)
      const set = await storedSet(device, typicalCard())
      const { applied } = await planAndApply(result, set)
      expect(applied).toBe(false)
      expect(result.current.state.error).toMatchObject({ action: 'apply', code: 'card.read-only' })
      expect((await device.sets.get(set.id))?.applied).toBeUndefined()
    })

    it('reports a card removed mid-apply, leaving the old manifest and the Set as they were', async () => {
      const fs = new FakeFileSystem(typicalCard().files)
      const { result, device } = await openCard(await FsaCardStore.open(fs.root))
      const before = fs.peek(MANIFEST_PATH)
      const set = await storedSet(device, typicalCard())
      let plan: SetPlan | null = null
      await act(async () => {
        plan = await result.current.actions.plan(set)
      })
      // The temp file is written, then the card disappears before the rename.
      fs.fail('move', 'NotFoundError')
      await act(() => result.current.actions.apply(plan!, { removeUnused: false }))
      expect(result.current.state.error).toEqual({
        action: 'apply',
        code: 'card.not-found',
        path: 'SETS/set-typical.json',
        step: 'manifest',
      })
      expect(result.current.state).toMatchObject({ busy: null, matchedSetId: null })
      expect(fs.peek(MANIFEST_PATH)).toBe(before)
      expect((await device.sets.get(set.id))?.applied).toBeUndefined()
    })

    it('reports a full card on apply', async () => {
      const fs = new FakeFileSystem(typicalCard().files)
      const { result, device } = await openCard(await FsaCardStore.open(fs.root))
      const set = await storedSet(device, typicalCard())
      let plan: SetPlan | null = null
      await act(async () => {
        plan = await result.current.actions.plan(set)
      })
      fs.fail('write', 'QuotaExceededError')
      await act(() => result.current.actions.apply(plan!, { removeUnused: false }))
      expect(result.current.state.error).toMatchObject({ action: 'apply', code: 'card.quota' })
    })

    it('does not apply when the old manifest cannot be kept', async () => {
      const store = memoryCard(typicalCard())
      const { result, device } = await openCard(store)
      const before = await store.read(MANIFEST_PATH)
      device.snapshots.failWith = 'quota'
      await planAndApply(result, await storedSet(device, typicalCard()))
      expect(result.current.state.error).toEqual({ action: 'apply', code: 'workspace.quota' })
      expect(await store.read(MANIFEST_PATH)).toEqual(before)
    })

    it('reports a card removed while loading', async () => {
      const fs = new FakeFileSystem(typicalCard().files)
      const store = await FsaCardStore.open(fs.root)
      fs.fail('entries', 'NotFoundError')
      const { result, opened } = await openCard(store)
      expect(opened).toBe(false)
      expect(result.current.state).toMatchObject({
        status: 'closed',
        error: { action: 'load', code: 'card.not-found' },
      })
    })

    it('reports a failed probe and records the file as unreadable', async () => {
      const fs = new FakeFileSystem(typicalCard().files)
      const { result } = await openCard(await FsaCardStore.open(fs.root))
      fs.fail('getFile', 'NotFoundError', 'COWBELL.wav')
      await act(() => result.current.actions.probe(['kits/perc/COWBELL.wav']))
      expect(result.current.state.error).toMatchObject({ action: 'probe', code: 'card.not-found' })
      expect(result.current.state.wav.get('kits/perc/COWBELL.wav')).toBeNull()
    })
  })
})
