import { describe, expect, it } from 'vitest'
import { MemoryCardStore } from '@/lib/card/memory-card-store'
import { MANIFEST_PATH, MANIFEST_TMP_PATH } from '@/lib/card/types'
import { FsaCardStore } from './fsa-card-store'
import { saveManifest } from './save-manifest'
import { FakeFileSystem } from './test/fake-fs-handle'

const card = (move = true) =>
  new FakeFileSystem(
    [
      [MANIFEST_PATH, 'old'],
      ['a.wav', 'x'],
    ],
    { move },
  )

describe('saveManifest', () => {
  it('replaces the manifest through the temp file, keeping its place', async () => {
    const store = new MemoryCardStore([
      [MANIFEST_PATH, 'old'],
      ['a.wav', 'x'],
    ])
    await saveManifest(store, 'new')
    expect(new TextDecoder().decode(await store.read(MANIFEST_PATH))).toBe('new')
    expect((await store.list()).map((entry) => entry.path)).toEqual([MANIFEST_PATH, 'a.wav'])
  })

  it('creates the manifest on an empty card and replaces a stale temp file', async () => {
    const fs = new FakeFileSystem([[MANIFEST_TMP_PATH, 'stale']])
    await saveManifest(await FsaCardStore.open(fs.root), 'new')
    expect(fs.peek(MANIFEST_PATH)).toBe('new')
    expect(fs.peek(MANIFEST_TMP_PATH)).toBeUndefined()
  })

  describe.each([
    { move: true, title: 'with move()' },
    { move: false, title: 'without move()' },
  ])('$title', ({ move }) => {
    it('saves', async () => {
      const fs = card(move)
      await saveManifest(await FsaCardStore.open(fs.root), 'new')
      expect(fs.peek(MANIFEST_PATH)).toBe('new')
      expect(fs.peek(MANIFEST_TMP_PATH)).toBeUndefined()
    })

    it('leaves the manifest alone when the temp file cannot be written', async () => {
      const fs = card(move)
      fs.fail('write', 'QuotaExceededError', MANIFEST_TMP_PATH)
      const store = await FsaCardStore.open(fs.root)
      await expect(saveManifest(store, 'new')).rejects.toMatchObject({ code: 'quota' })
      expect(fs.peek(MANIFEST_PATH)).toBe('old')
      expect(fs.peek(MANIFEST_TMP_PATH)).toBeUndefined()
    })

    it('leaves the manifest alone when the temp file cannot be closed', async () => {
      const fs = card(move)
      fs.fail('close', 'UnknownError', MANIFEST_TMP_PATH)
      const store = await FsaCardStore.open(fs.root)
      await expect(saveManifest(store, 'new')).rejects.toMatchObject({ code: 'unknown' })
      expect(fs.peek(MANIFEST_PATH)).toBe('old')
      expect(fs.peek(MANIFEST_TMP_PATH)).toBeUndefined()
    })

    it('leaves the manifest alone when the rename fails, removing the temp file', async () => {
      const fs = card(move)
      // With move() the rename is one call; without it, the copy onto the manifest fails.
      if (move) fs.fail('move', 'NotAllowedError', MANIFEST_TMP_PATH)
      else fs.fail('write', 'NotAllowedError', MANIFEST_PATH)
      const store = await FsaCardStore.open(fs.root)
      const error = await saveManifest(store, 'new').catch((caught: unknown) => caught)
      expect(error).toMatchObject({ code: 'not-allowed' })
      expect((error as Error).cause).toBeInstanceOf(DOMException)
      expect(fs.peek(MANIFEST_PATH)).toBe('old')
      expect(fs.peek(MANIFEST_TMP_PATH)).toBeUndefined()
    })

    it('rethrows the save error even if the temp file cannot be removed', async () => {
      const fs = card(move)
      if (move) fs.fail('move', 'QuotaExceededError', MANIFEST_TMP_PATH)
      else fs.fail('write', 'QuotaExceededError', MANIFEST_PATH)
      fs.fail('removeEntry', 'NotAllowedError', MANIFEST_TMP_PATH)
      const store = await FsaCardStore.open(fs.root)
      await expect(saveManifest(store, 'new')).rejects.toMatchObject({ code: 'quota' })
      expect(fs.peek(MANIFEST_PATH)).toBe('old')
      expect(fs.peek(MANIFEST_TMP_PATH)).toBe('new')
    })
  })

  it('does nothing on a read-only card', async () => {
    const store = new MemoryCardStore([[MANIFEST_PATH, 'old']], { writable: false })
    await expect(saveManifest(store, 'new')).rejects.toMatchObject({ code: 'read-only' })
    expect(new TextDecoder().decode(await store.read(MANIFEST_PATH))).toBe('old')
  })
})
