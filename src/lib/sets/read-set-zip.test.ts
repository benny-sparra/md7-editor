import { zipSync, type Zippable } from 'fflate'
import { describe, expect, it } from 'vitest'

import { buildBackupZip } from '@/lib/card/backup-zip'
import { MemoryCardStore } from '@/lib/card/memory-card-store'
import { serialiseLoadInfo } from '@/lib/card/serialise'
import { MANIFEST_PATH, type LoadInfo } from '@/lib/card/types'
import { MemorySampleLibrary } from '@/lib/workspace/memory-sample-library'
import { typicalCard } from '@/test/fixtures/cards'
import { cardInfo, emptySet, typicalSet } from '@/test/fixtures/sets'
import { md7Wav } from '@/test/fixtures/wav'

import { exportSetZip } from './export-zip'
import { readCardState } from './plan-apply'
import { importSetZip, readSetZip, SET_ZIP_LIMITS, SetZipError } from './read-set-zip'

const encoder = new TextEncoder()

/** A `File`-shaped source for `importSetZip`. */
const source = (bytes: Uint8Array, name = 'Kit.zip') => ({
  name,
  size: bytes.byteLength,
  arrayBuffer: async () => bytes.slice().buffer,
})

const slot = (number: number, file: string) => ({
  slot: number,
  file,
  start: 0,
  end: 0,
  sample_rate_hz: 48_000,
  channels: 1,
  frames: 100,
  duration_ms: 2,
  pitch: { mode: 'original' as const, base_note: 60, fine_cents: 0 },
})

const manifest = (files: string[]): string =>
  serialiseLoadInfo({
    ...emptySet().info,
    slots: files.map((file, index) => slot(258 + index, file)),
  } satisfies LoadInfo)

/**
 * Rewrites the size the zip's directory declares for `name`, as a hostile zip could, without
 * touching the data. `fflate` sizes its output buffer from this value.
 */
function declareSize(zip: Uint8Array, name: string, size: number): Uint8Array {
  const out = zip.slice()
  const view = new DataView(out.buffer)
  const wanted = encoder.encode(name)
  for (let offset = 0; offset + 46 < out.length; offset++) {
    if (view.getUint32(offset, true) !== 0x02014b50) continue
    const nameLength = view.getUint16(offset + 28, true)
    const found = out.subarray(offset + 46, offset + 46 + nameLength)
    if (found.length === wanted.length && found.every((byte, index) => byte === wanted[index])) {
      view.setUint32(offset + 24, size, true)
      return out
    }
  }
  throw new Error(`No ${name} in the zip`)
}

async function refused(bytes: Uint8Array): Promise<string> {
  try {
    await readSetZip(bytes, 'Kit')
  } catch (error) {
    if (error instanceof SetZipError) return error.code
    throw error
  }
  throw new Error('The zip was read')
}

describe('importSetZip', () => {
  it('gives back the exported Set: the same manifest and the same samples', async () => {
    const { set, library } = await typicalSet()
    const zip = await exportSetZip(set, library)
    const fresh = new MemorySampleLibrary()
    const { set: imported, issues } = await importSetZip(source(zip, 'Typical.zip'), fresh, {
      name: 'Typical',
      id: 'back',
      now: () => 7,
    })
    expect(issues).toEqual([])
    expect(imported).toEqual({
      id: 'back',
      name: 'Typical',
      createdAt: 7,
      updatedAt: 7,
      info: set.info,
      files: set.files,
      origin: { kind: 'zip', fileName: 'Typical.zip' },
    })
    for (const [path, id] of Object.entries(set.files)) {
      expect(await fresh.readMd7(imported.files[path])).toEqual(await library.readMd7(id))
    }
    expect(await fresh.list()).toHaveLength(Object.keys(set.files).length)
  })

  it('reads a card backup, leaving out files the manifest does not use', async () => {
    const card = typicalCard()
    const store = new MemoryCardStore(card.files, { label: 'typical' })
    const state = await readCardState(store)
    const zip = await buildBackupZip(store, state.entries, cardInfo(card))
    const { set } = await importSetZip(source(zip), new MemorySampleLibrary(), { name: 'Kit' })
    expect(set.info).toEqual(cardInfo(card))
    expect(Object.keys(set.files)).not.toContain('kits/808/cowbell.wav')
  })

  it('refuses a zip over the size limit before reading it', async () => {
    const zip = zipSync({ [MANIFEST_PATH]: encoder.encode(manifest([])) })
    let read = false
    const big = {
      name: 'Big.zip',
      size: SET_ZIP_LIMITS.zipBytes + 1,
      arrayBuffer: async () => {
        read = true
        return zip.slice().buffer
      },
    }
    await expect(importSetZip(big, new MemorySampleLibrary(), { name: 'Big' })).rejects.toThrow(
      SetZipError,
    )
    expect(read).toBe(false)
  })
})

describe('readSetZip', () => {
  it('finds a card folder zipped whole, ignoring macOS leftovers', async () => {
    const wav = md7Wav(100)
    const zip = zipSync({
      'MD7/load_info.json': encoder.encode(manifest(['samples/kick.wav'])),
      'MD7/samples/kick.wav': wav,
      'MD7/mic_take_1.wav': md7Wav(10),
      '__MACOSX/MD7/._load_info.json': new Uint8Array(4),
    })
    const { store, entries, issues } = await readSetZip(zip, 'Kit')
    expect(issues).toEqual([])
    expect(store.label).toBe('Kit')
    expect(store.writable).toBe(false)
    expect(entries.filter((entry) => entry.kind === 'file').map((entry) => entry.path)).toEqual([
      MANIFEST_PATH,
      'samples/kick.wav',
    ])
    expect(await store.read('samples/kick.wav')).toEqual(wav)
  })

  it('matches manifest paths without case, as the card does', async () => {
    const zip = zipSync({
      [MANIFEST_PATH]: encoder.encode(manifest(['Samples/KICK.wav'])),
      'samples/kick.wav': md7Wav(100),
    })
    const { set, issues } = await importSetZip(source(zip), new MemorySampleLibrary(), {
      name: 'Kit',
    })
    expect(issues).toEqual([])
    expect(Object.keys(set.files)).toEqual(['samples/kick.wav'])
  })

  it('never inflates a file the manifest does not use', async () => {
    const zip = zipSync({
      [MANIFEST_PATH]: encoder.encode(manifest(['kick.wav'])),
      'kick.wav': md7Wav(100),
      'huge.bin': [new Uint8Array(1000), { level: 0 }],
    })
    // Inflating this entry would ask for a 4 GB buffer. A stored entry is the one place fflate
    // trusts a declared size, since it checks deflated ones against a 1032:1 ratio.
    const { store } = await readSetZip(declareSize(zip, 'huge.bin', 0xffff_fff0), 'Kit')
    expect(await store.exists('huge.bin')).toBe(false)
  })

  it('refuses a deflated entry that declares far more than it can inflate to', async () => {
    const zip = zipSync({
      [MANIFEST_PATH]: encoder.encode(manifest([])),
      'huge.bin': [new Uint8Array(1000), { level: 6 }],
    })
    expect(await refused(declareSize(zip, 'huge.bin', 0xffff_fff0))).toBe('not-a-zip')
  })

  it('keeps the manifest’s warnings and reports files it cannot add', async () => {
    const zip = zipSync({
      [MANIFEST_PATH]: encoder.encode(
        `${manifest(['gone.wav', 'broken.wav', '../escape.wav'])}trailing`,
      ),
      'broken.wav': encoder.encode('not a wav'),
    })
    const { set, issues } = await importSetZip(source(zip), new MemorySampleLibrary(), {
      name: 'Kit',
    })
    expect(issues.map((issue) => [issue.code, issue.path])).toEqual([
      ['manifest.trailing-text', MANIFEST_PATH],
      ['slot.file-missing', 'gone.wav'],
      ['wav.unreadable', 'broken.wav'],
      ['slot.file-missing', '../escape.wav'],
    ])
    // The Set still names them, so its checks show what's wrong.
    expect(set.info.slots).toHaveLength(3)
    expect(set.files).toEqual({})
  })

  it('refuses what is not a zip', async () => {
    expect(await refused(encoder.encode('hello, not a zip'))).toBe('not-a-zip')
  })

  it.each([['../load_info.json'], ['/load_info.json'], ['C:\\load_info.json'], ['a\\..\\b.wav']])(
    'refuses an entry named %s',
    async (name) => {
      const zip = zipSync({
        [MANIFEST_PATH]: encoder.encode(manifest([])),
        [name]: new Uint8Array(1),
      })
      expect(await refused(zip)).toBe('unsafe-path')
    },
  )

  it('refuses a zip with too many entries', async () => {
    const files: Zippable = { [MANIFEST_PATH]: encoder.encode(manifest([])) }
    for (let index = 0; index < SET_ZIP_LIMITS.entries; index++) {
      files[`f${index}.txt`] = new Uint8Array(0)
    }
    expect(await refused(zipSync(files))).toBe('too-many-files')
  })

  it('refuses used files whose declared sizes add up past the limit', async () => {
    const zip = zipSync({
      [MANIFEST_PATH]: encoder.encode(manifest(['a.wav', 'b.wav'])),
      'a.wav': [md7Wav(100), { level: 0 }],
      'b.wav': [md7Wav(100), { level: 0 }],
    })
    const half = Math.ceil(SET_ZIP_LIMITS.usedBytes / 2) + 1
    expect(await refused(declareSize(declareSize(zip, 'a.wav', half), 'b.wav', half))).toBe(
      'too-large',
    )
  })

  it('refuses a zip with no manifest at its root or in one top folder', async () => {
    expect(await refused(zipSync({ 'kick.wav': md7Wav(10) }))).toBe('no-manifest')
    expect(
      await refused(
        zipSync({
          'a/load_info.json': encoder.encode(manifest([])),
          'b/kick.wav': md7Wav(10),
        }),
      ),
    ).toBe('no-manifest')
  })

  it.each([
    ['is not JSON', encoder.encode('not json')],
    ['is over the device’s limit', encoder.encode(`{${' '.repeat(70_000)}}`)],
  ])('refuses a manifest that %s', async (_, text) => {
    expect(await refused(zipSync({ [MANIFEST_PATH]: text }))).toBe('invalid-manifest')
  })
})
