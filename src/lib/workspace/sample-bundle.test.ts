import { unzipSync, zipSync } from 'fflate'
import { describe, expect, it, vi } from 'vitest'

import { SET_ZIP_LIMITS } from '@/lib/sets/read-set-zip'

import {
  buildLibraryZip,
  expandSources,
  folderTags,
  libraryZipName,
  type BundleSource,
} from './sample-bundle'
import type { LibrarySample } from './types'

/** The zip members `unzipSync` was told to inflate. */
const inflated = vi.hoisted((): string[] => [])
vi.mock('fflate', async (importOriginal) => {
  const fflate = await importOriginal<typeof import('fflate')>()
  const watched: typeof fflate.unzipSync = (data, options) =>
    fflate.unzipSync(data, {
      filter: (file) => {
        const take = options?.filter?.(file) ?? true
        if (take) inflated.push(file.name)
        return take
      },
    })
  return { ...fflate, unzipSync: watched }
})

const file = (
  name: string,
  bytes: Uint8Array = new Uint8Array([1, 2, 3]),
  type?: string,
): BundleSource => ({
  name,
  ...(type ? { type } : {}),
  arrayBuffer: async () => bytes.slice().buffer,
})

const sample = (id: string, name: string) => ({ id, name }) as LibrarySample

describe('expandSources', () => {
  it('opens zips, keeps audio files and skips the rest', async () => {
    const zip = zipSync({
      'kit/KICK.wav': new Uint8Array([7]),
      'kit/notes.txt': new Uint8Array([0]),
      '__MACOSX/kit/._KICK.wav': new Uint8Array([0]),
      'kit/.hidden.wav': new Uint8Array([0]),
      'SNARE.aiff': new Uint8Array([8]),
    })
    const { files, unreadable, skipped } = await expandSources([
      file('drums.zip', zip),
      file('hat.wav'),
      file('readme.md'),
      file('voice', undefined, 'audio/ogg'),
    ])
    expect(files.map((f) => f.name)).toEqual(['KICK.wav', 'SNARE.aiff', 'hat.wav', 'voice'])
    expect(new Uint8Array(await files[0].arrayBuffer())).toEqual(new Uint8Array([7]))
    expect(unreadable).toEqual([])
    expect(skipped).toEqual(['readme.md'])
  })

  it('gives each zip member a path inside a folder named after the zip', async () => {
    const zip = zipSync({ '808/KICK.wav': new Uint8Array([7]), 'HAT.wav': new Uint8Array([8]) })
    const { files } = await expandSources([
      file('drums.zip', zip),
      { ...file('Kits.ZIP', zip), path: 'Packs/Kits.ZIP' },
      { ...file('hat.wav'), path: 'Packs/hats/hat.wav' },
    ])
    expect(files.map((f) => f.path)).toEqual([
      'drums/808/KICK.wav',
      'drums/HAT.wav',
      'Packs/Kits/808/KICK.wav',
      'Packs/Kits/HAT.wav',
      'Packs/hats/hat.wav',
    ])
  })

  it('reports a zip it cannot read', async () => {
    const { files, unreadable } = await expandSources([file('broken.zip', new Uint8Array([1]))])
    expect(files).toEqual([])
    expect(unreadable).toEqual(['broken.zip'])
  })
})

describe('expandSources limits', () => {
  const zip = zipSync({ 'a.wav': new Uint8Array(100), 'b.wav': new Uint8Array(100) })

  it.each([
    ['declared size', { usedBytes: 199 }],
    ['entry count', { entries: 1 }],
    ['zip size', { zipBytes: zip.byteLength - 1 }],
  ])('refuses a zip over the %s limit and takes the other files', async (_, limit) => {
    inflated.length = 0
    const { files, unreadable } = await expandSources([file('big.zip', zip), file('hat.wav')], {
      ...SET_ZIP_LIMITS,
      ...limit,
    })
    expect(unreadable).toEqual(['big.zip'])
    expect(files.map((f) => f.name)).toEqual(['hat.wav'])
    expect(inflated).toEqual([])
  })

  it('refuses by the size a header declares, before inflating', async () => {
    // A small zip whose directory says its one file is over the real limit. It is stored, as
    // `fflate` itself refuses a deflated file declared at over 1032 times its packed size.
    const bomb = zipSync({ 'a.wav': new Uint8Array(100) }, { level: 0 })
    const view = new DataView(bomb.buffer)
    const directory = view.getUint32(bomb.byteLength - 6, true)
    view.setUint32(directory + 24, SET_ZIP_LIMITS.usedBytes + 1, true)
    inflated.length = 0
    const { unreadable } = await expandSources([file('bomb.zip', bomb)])
    expect(unreadable).toEqual(['bomb.zip'])
    expect(inflated).toEqual([])
  })

  it('does not read a zip whose given size is too large', async () => {
    const arrayBuffer = vi.fn()
    const source = { name: 'huge.zip', size: SET_ZIP_LIMITS.zipBytes + 1, arrayBuffer }
    expect((await expandSources([source])).unreadable).toEqual(['huge.zip'])
    expect(arrayBuffer).not.toHaveBeenCalled()
  })

  it('takes a zip that is just within the limits', async () => {
    const limits = { zipBytes: zip.byteLength, usedBytes: 200, entries: 2 }
    const { files, unreadable } = await expandSources([file('ok.zip', zip)], limits)
    expect(unreadable).toEqual([])
    expect(files.map((f) => f.name)).toEqual(['a.wav', 'b.wav'])
  })
})

describe('folderTags', () => {
  it('tags a file with every folder it sat in, outermost first', () => {
    expect(folderTags('Kits/808/kick.wav')).toEqual(['Kits', '808'])
    expect(folderTags('Loops/break.wav')).toEqual(['Loops'])
  })

  it('gives no tags to a file with no folder', () => {
    expect(folderTags('kick.wav')).toEqual([])
    expect(folderTags(undefined)).toEqual([])
    expect(folderTags('')).toEqual([])
  })

  it('leaves out hidden folders and macOS zip leftovers', () => {
    expect(folderTags('__MACOSX/Kits/.cache/ kick /a.wav')).toEqual(['Kits', 'kick'])
  })
})

describe('buildLibraryZip', () => {
  it('names each WAV after its sample, numbering clashes and making names safe', async () => {
    const bytes: Record<string, Uint8Array> = {
      a: new Uint8Array([1]),
      b: new Uint8Array([2]),
      c: new Uint8Array([3]),
    }
    const zip = await buildLibraryZip({ readMd7: async (id) => bytes[id] }, [
      sample('a', 'Kick'),
      sample('b', 'kick'),
      sample('c', 'Hat/Open?'),
    ])
    expect(unzipSync(zip)).toEqual({
      'Kick.wav': bytes.a,
      'kick (2).wav': bytes.b,
      'Hat_Open_.wav': bytes.c,
    })
  })

  it('round-trips through expandSources', async () => {
    const zip = await buildLibraryZip({ readMd7: async () => new Uint8Array([9]) }, [
      sample('a', 'Clap'),
    ])
    const { files } = await expandSources([file('MD7-samples.zip', zip)])
    expect(files.map((f) => f.name)).toEqual(['Clap.wav'])
  })
})

it('names the export with the local date and time', () => {
  expect(libraryZipName(new Date(2026, 11, 2, 9, 5))).toBe('MD7-samples-2026-12-02-0905.zip')
})
