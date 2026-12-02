import { unzipSync } from 'fflate'
import { describe, expect, it } from 'vitest'

import { firmwareExampleCard, emptyCard } from '@/test/fixtures/cards'
import { md7Wav } from '@/test/fixtures/wav'
import { backupFileName, buildBackupZip } from './backup-zip'
import type { CardEntry } from './card-store'
import { MemoryCardStore } from './memory-card-store'
import { parseLoadInfo } from './parse'
import { MANIFEST_PATH } from './types'

async function cardOf(files: ConstructorParameters<typeof MemoryCardStore>[0]) {
  const store = new MemoryCardStore(files)
  const entries: CardEntry[] = []
  for await (const entry of store.walk()) entries.push(entry)
  return { store, entries }
}

describe('buildBackupZip', () => {
  it('zips the manifest and every WAV it references, byte for byte', async () => {
    const fixture = firmwareExampleCard()
    const { store, entries } = await cardOf([...fixture.files, ['UNUSED.wav', md7Wav(10)]])
    const text = new TextDecoder().decode(await store.read(MANIFEST_PATH))
    const zip = unzipSync(await buildBackupZip(store, entries, parseLoadInfo(text).info))
    expect(Object.keys(zip).sort()).toEqual(
      [MANIFEST_PATH, 'MIC_TAKE_03.WAV', 'kits/808/KICK_808.wav'].sort(),
    )
    for (const [path, data] of Object.entries(zip)) {
      expect([...data]).toEqual([...(await store.read(path))])
    }
  })

  it('matches manifest paths to card paths ignoring case, as FAT does', async () => {
    const fixture = firmwareExampleCard()
    const files = fixture.files.map(([path, data]): [string, string | Uint8Array] =>
      path === 'MIC_TAKE_03.WAV' ? ['mic_take_03.wav', data] : [path, data],
    )
    const { store, entries } = await cardOf(files)
    const text = new TextDecoder().decode(await store.read(MANIFEST_PATH))
    const zip = unzipSync(await buildBackupZip(store, entries, parseLoadInfo(text).info))
    expect(Object.keys(zip)).toContain('mic_take_03.wav')
  })

  it('skips referenced files that are missing, and a missing manifest', async () => {
    const example = await cardOf(firmwareExampleCard().files)
    const info = parseLoadInfo(
      new TextDecoder().decode(await example.store.read(MANIFEST_PATH)),
    ).info
    const { store, entries } = await cardOf(emptyCard().files)
    expect(unzipSync(await buildBackupZip(store, entries, info))).toEqual({})
  })
})

describe('backupFileName', () => {
  it('stamps the card label with the local date and time', () => {
    expect(backupFileName('SDCARD', new Date(2026, 11, 2, 14, 5))).toBe(
      'SDCARD-backup-2026-12-02-1405.zip',
    )
  })

  it('replaces characters that are unsafe in file names', () => {
    expect(backupFileName('MY CARD/1', new Date(2026, 0, 9, 8, 7))).toBe(
      'MY_CARD_1-backup-2026-01-09-0807.zip',
    )
    expect(backupFileName('', new Date(2026, 0, 9, 8, 7))).toBe('card-backup-2026-01-09-0807.zip')
  })
})
