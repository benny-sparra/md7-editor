import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { testSignalCard, typicalCard } from '../src/test/fixtures/cards.ts'
import { CARDS, blockingEntries, writeCard } from './write-test-card.ts'

let root: string

beforeEach(async () => {
  root = await mkdtemp(path.join(tmpdir(), 'md7-card-'))
})

afterEach(async () => {
  await rm(root, { recursive: true, force: true })
})

describe('write-test-card', () => {
  it('offers every fixture card under its own name', () => {
    for (const [name, make] of Object.entries(CARDS)) expect(make().name).toBe(name)
  })

  it('writes every file of a card, in folders', async () => {
    const card = testSignalCard()
    expect(await writeCard(card, root)).toBe(card.files.length)
    const [manifestPath, manifest] = card.files[0]
    expect(await readFile(path.join(root, manifestPath), 'utf8')).toBe(manifest)
    expect(await readdir(path.join(root, 'listing'))).toHaveLength(40)
    const [file, data] = card.files.find(([name]) => name === 'tones/SINE48_BASE72.wav')!
    expect(new Uint8Array(await readFile(path.join(root, file)))).toEqual(data)
  })

  it('creates a folder that does not exist yet', async () => {
    const target = path.join(root, 'new')
    await writeCard(typicalCard(), target)
    expect(await readdir(target)).toContain('load_info.json')
  })

  it('accepts a fresh volume but refuses one with files on it', async () => {
    await mkdir(path.join(root, '.Spotlight-V100'))
    await mkdir(path.join(root, 'System Volume Information'))
    await writeFile(path.join(root, '._load_info.json'), '')
    await expect(writeCard(typicalCard(), root)).resolves.toBeGreaterThan(0)
    await expect(writeCard(typicalCard(), root)).rejects.toThrow('is not empty')
  })

  it('only counts visible, non-system entries as in use', () => {
    expect(blockingEntries(['.fseventsd', '.Trashes', 'System Volume Information'])).toEqual([])
    expect(blockingEntries(['DCIM', '.Trashes', 'load_info.json'])).toEqual([
      'DCIM',
      'load_info.json',
    ])
  })
})
