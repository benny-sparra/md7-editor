import { act, renderHook, waitFor } from '@testing-library/react'
import { unzipSync } from 'fflate'
import { describe, expect, it } from 'vitest'

import { FsaCardStore } from '@/lib/card/adapters/fsa-card-store'
import { FakeFileSystem } from '@/lib/card/adapters/test/fake-fs-handle'
import { CardStoreError, type CardStore } from '@/lib/card/card-store'
import { MemoryCardStore } from '@/lib/card/memory-card-store'
import { clearKitKey, setTrim } from '@/lib/card/model'
import { serialiseLoadInfo } from '@/lib/card/serialise'
import { KIT_EMPTY, MANIFEST_PATH, MANIFEST_TMP_PATH } from '@/lib/card/types'
import {
  brokenCard,
  emptyCard,
  firmwareExampleCard,
  typicalCard,
  type CardFixture,
} from '@/test/fixtures/cards'
import { md7Wav } from '@/test/fixtures/wav'
import { fakeDevice, withDevice } from './test/fake-device'
import { useCard } from './use-card'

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
      dirty: false,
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
    expect(state.dirty).toBe(false)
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
    expect(result.current.state.dirty).toBe(false)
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

  it('tracks edits as dirty and validates the edited manifest', async () => {
    const { result } = await openCard(memoryCard(typicalCard()))
    act(() => result.current.actions.edit((info) => clearKitKey(info, 0)))
    expect(result.current.state.dirty).toBe(true)
    expect(result.current.state.info.kit[0]).toBe(KIT_EMPTY)
    // Undoing the edit by hand makes it clean again.
    act(() =>
      result.current.actions.edit((info) => ({ ...info, kit: [258, ...info.kit.slice(1)] })),
    )
    expect(result.current.state.dirty).toBe(false)
  })

  it('throws bad edit arguments straight to the caller', async () => {
    const { result } = await openCard(memoryCard(typicalCard()))
    expect(() => result.current.actions.edit((info) => setTrim(info, 258, 10, 5))).toThrow(
      RangeError,
    )
    expect(result.current.state.dirty).toBe(false)
  })

  it('saves through the temp file, backing up the old manifest first', async () => {
    const store = memoryCard(typicalCard(), 'SDCARD')
    const { result, device } = await openCard(store)
    const original = result.current.state.manifestText
    act(() => result.current.actions.edit((info) => clearKitKey(info, 0)))
    let saved = false
    await act(async () => {
      saved = await result.current.actions.save()
    })
    expect(saved).toBe(true)
    const written = new TextDecoder().decode(await store.read(MANIFEST_PATH))
    expect(written).toBe(serialiseLoadInfo(result.current.state.info))
    expect(await store.exists(MANIFEST_TMP_PATH)).toBe(false)
    expect(result.current.state).toMatchObject({ dirty: false, saving: false, error: null })
    expect(device.snapshots.items).toEqual([
      { cardLabel: 'SDCARD', takenAt: expect.any(Number), manifestText: original },
    ])
    expect(result.current.state.backup?.manifestText).toBe(original)

    // Only the first save backs up.
    act(() => result.current.actions.edit((info) => clearKitKey(info, 1)))
    await act(() => result.current.actions.save())
    expect(device.snapshots.items).toHaveLength(1)
  })

  it('needs no backup for a card that had no manifest', async () => {
    const store = memoryCard(emptyCard())
    const { result, device } = await openCard(store)
    await act(() => result.current.actions.save())
    expect(await store.exists(MANIFEST_PATH)).toBe(true)
    expect(device.snapshots.items).toEqual([])
    expect(result.current.state.entries.map((entry) => entry.path)).toEqual([MANIFEST_PATH])
  })

  describe('backup zip', () => {
    const unzip = (bytes: Uint8Array) => unzipSync(bytes)

    it('downloads the card as it was before the first save, once per session', async () => {
      const store = memoryCard(firmwareExampleCard(), 'SDCARD')
      const { result, device } = await openCard(store)
      const original = result.current.state.manifestText
      act(() => result.current.actions.edit((info) => clearKitKey(info, 0)))
      await act(() => result.current.actions.save())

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

      act(() => result.current.actions.edit((info) => clearKitKey(info, 1)))
      await act(() => result.current.actions.save())
      await act(() => result.current.actions.writeFile('NEW.wav', md7Wav(10)))
      expect(device.downloads).toHaveLength(1)
    })

    it('downloads before a sample is first copied to the card', async () => {
      const store = memoryCard(typicalCard())
      const { result, device } = await openCard(store)
      await act(async () => {
        await Promise.all([
          result.current.actions.writeFile('samples/A.wav', md7Wav(10)),
          result.current.actions.writeFile('samples/B.wav', md7Wav(10)),
        ])
      })
      expect(device.downloads).toHaveLength(1)
      expect(Object.keys(unzip(device.downloads[0].bytes))).not.toContain('samples/A.wav')
      expect(await store.exists('samples/B.wav')).toBe(true)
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
      await act(() => result.current.actions.save())
      act(() => result.current.actions.edit((info) => clearKitKey(info, 0)))
      await act(() => result.current.actions.save())
      expect(device.downloads).toEqual([])
      expect(result.current.state.backupZip).toBeNull()
    })

    it('takes a new zip when the card is opened again', async () => {
      const store = memoryCard(typicalCard())
      const { result, device } = await openCard(store)
      act(() => result.current.actions.edit((info) => clearKitKey(info, 0)))
      await act(() => result.current.actions.save())
      await act(() => result.current.actions.open())
      expect(result.current.state.backupZip).toBeNull()
      act(() => result.current.actions.edit((info) => clearKitKey(info, 1)))
      await act(() => result.current.actions.save())
      expect(device.downloads).toHaveLength(2)
    })

    it('writes nothing when the card cannot be read for the zip, and tries again', async () => {
      const fs = new FakeFileSystem(typicalCard().files)
      const { result, device } = await openCard(await FsaCardStore.open(fs.root))
      const before = fs.peek(MANIFEST_PATH)
      act(() => result.current.actions.edit((info) => clearKitKey(info, 0)))
      fs.fail('getFile', 'NotFoundError')
      let saved = true
      await act(async () => {
        saved = await result.current.actions.save()
      })
      expect(saved).toBe(false)
      expect(result.current.state.error).toEqual({ action: 'backup', code: 'card.not-found' })
      expect(result.current.state).toMatchObject({ dirty: true, saving: false, backup: null })
      expect(fs.peek(MANIFEST_PATH)).toBe(before)
      expect(device.snapshots.items).toEqual([])
      expect(device.downloads).toEqual([])

      let header: unknown = null
      await act(async () => {
        header = await result.current.actions.writeFile('samples/X.wav', md7Wav(10))
      })
      expect(header).toBeUndefined()
      expect(fs.peek('samples/X.wav')).toBeUndefined()

      fs.clearFailures()
      await act(() => result.current.actions.save())
      expect(result.current.state).toMatchObject({ dirty: false, error: null })
      expect(device.downloads).toHaveLength(1)
    })
  })

  it('restores a snapshot as an edit', async () => {
    const { result } = await openCard(memoryCard(typicalCard()))
    const before = result.current.state.manifestText ?? ''
    act(() => result.current.actions.edit((info) => clearKitKey(info, 0)))
    act(() => result.current.actions.restore(before))
    expect(result.current.state.dirty).toBe(false)
  })

  it('rescans the card, keeping edits', async () => {
    const store = memoryCard(typicalCard())
    const { result } = await openCard(store)
    act(() => result.current.actions.edit((info) => clearKitKey(info, 0)))
    await store.write('NEW.wav', md7Wav(10))
    await store.remove('kits/808/KICK.wav')
    await act(() => result.current.actions.rescan())
    const paths = result.current.state.entries.map((entry) => entry.path)
    expect(paths).toContain('NEW.wav')
    expect(result.current.state.wav.has('kits/808/KICK.wav')).toBe(false)
    expect(result.current.state.dirty).toBe(true)
    expect(result.current.state.issues.map((issue) => issue.code)).toContain('slot.file-missing')
  })

  it('writes a file and reads its header', async () => {
    const store = memoryCard(typicalCard())
    const { result } = await openCard(store)
    let header
    await act(async () => {
      header = await result.current.actions.writeFile('samples/NEW.wav', md7Wav(480))
    })
    expect(header).toMatchObject({ frames: 480 })
    expect(result.current.state.entries).toEqual(
      expect.arrayContaining([
        { path: 'samples', kind: 'dir' },
        { path: 'samples/NEW.wav', kind: 'file', size: expect.any(Number) },
      ]),
    )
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

    it('opens a card without write permission read-only, and refuses to save', async () => {
      const fs = new FakeFileSystem(typicalCard().files, { permission: 'denied' })
      const { result } = await openCard(await FsaCardStore.open(fs.root))
      expect(result.current.state.writable).toBe(false)
      act(() => result.current.actions.edit((info) => clearKitKey(info, 0)))
      let saved = true
      await act(async () => {
        saved = await result.current.actions.save()
      })
      expect(saved).toBe(false)
      expect(result.current.state.error).toEqual({ action: 'save', code: 'card.read-only' })
      expect(result.current.state.dirty).toBe(true)
    })

    it('reports a card removed mid-save and keeps the edits', async () => {
      const fs = new FakeFileSystem(typicalCard().files)
      const { result } = await openCard(await FsaCardStore.open(fs.root))
      const before = fs.peek(MANIFEST_PATH)
      act(() => result.current.actions.edit((info) => clearKitKey(info, 0)))
      // The temp file is written, then the card disappears before the rename.
      fs.fail('move', 'NotFoundError')
      await act(() => result.current.actions.save())
      expect(result.current.state.error).toEqual({ action: 'save', code: 'card.not-found' })
      expect(result.current.state).toMatchObject({ dirty: true, saving: false })
      expect(fs.peek(MANIFEST_PATH)).toBe(before)
    })

    it('reports a full card on save', async () => {
      const fs = new FakeFileSystem(typicalCard().files)
      const { result } = await openCard(await FsaCardStore.open(fs.root))
      act(() => result.current.actions.edit((info) => clearKitKey(info, 0)))
      fs.fail('write', 'QuotaExceededError')
      await act(() => result.current.actions.save())
      expect(result.current.state.error).toEqual({ action: 'save', code: 'card.quota' })
    })

    it('does not save when the backup cannot be stored', async () => {
      const store = memoryCard(typicalCard())
      const { result, device } = await openCard(store)
      const before = await store.read(MANIFEST_PATH)
      device.snapshots.failWith = 'quota'
      act(() => result.current.actions.edit((info) => clearKitKey(info, 0)))
      await act(() => result.current.actions.save())
      expect(result.current.state.error).toEqual({ action: 'save', code: 'workspace.quota' })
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

    it('reports a failed write', async () => {
      const fs = new FakeFileSystem(typicalCard().files)
      const { result } = await openCard(await FsaCardStore.open(fs.root))
      fs.fail('write', 'QuotaExceededError')
      let header: unknown = null
      await act(async () => {
        header = await result.current.actions.writeFile('samples/X.wav', md7Wav(10))
      })
      expect(header).toBeUndefined()
      expect(result.current.state.error).toEqual({
        action: 'write',
        code: 'card.quota',
        path: 'samples/X.wav',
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
