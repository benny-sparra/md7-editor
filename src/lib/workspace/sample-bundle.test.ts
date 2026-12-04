import { unzipSync, zipSync } from 'fflate'
import { describe, expect, it } from 'vitest'

import {
  buildLibraryZip,
  expandSources,
  folderTags,
  libraryZipName,
  type BundleSource,
} from './sample-bundle'
import type { LibrarySample } from './types'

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
