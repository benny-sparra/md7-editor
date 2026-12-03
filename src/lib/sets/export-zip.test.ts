import { unzipSync } from 'fflate'
import { describe, expect, it } from 'vitest'

import { serialiseLoadInfo } from '@/lib/card/serialise'
import { MANIFEST_PATH } from '@/lib/card/types'
import { typicalCard } from '@/test/fixtures/cards'
import { typicalSet } from '@/test/fixtures/sets'

import { exportSetZip } from './export-zip'

describe('exportSetZip', () => {
  it('lays out the manifest and its WAVs like a card', async () => {
    const { set, library } = await typicalSet()
    const files = unzipSync(await exportSetZip(set, library))
    const paths = [...new Set(set.info.slots.map((record) => record.file))]
    expect(Object.keys(files).sort()).toEqual([MANIFEST_PATH, ...paths].sort())
    expect(new TextDecoder().decode(files[MANIFEST_PATH])).toBe(serialiseLoadInfo(set.info))
    const card = new Map(typicalCard().files)
    for (const path of paths) expect(files[path]).toEqual(card.get(path))
  })

  it('reports a sample the Library no longer has', async () => {
    const { set, library } = await typicalSet()
    const path = set.info.slots[0].file
    await library.remove(set.files[path.toLowerCase()])
    await expect(exportSetZip(set, library)).rejects.toMatchObject({
      code: 'sample-missing',
      step: 'export',
      path,
    })
  })
})
