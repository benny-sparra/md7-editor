import { describe, expect, it } from 'vitest'

import { KIT_EMPTY } from '@/lib/card/types'
import { MemorySampleLibrary } from '@/lib/workspace/memory-sample-library'

import { starterContent } from './starter-set'

describe('starterContent', () => {
  it('puts the example drums in the Library and on the first kit keys', async () => {
    const library = new MemorySampleLibrary()
    const { info, files } = await starterContent(library)

    expect(info.slots.map((slot) => slot.file).slice(0, 2)).toEqual([
      'kits/starter/KICK.wav',
      'kits/starter/SNARE.wav',
    ])
    expect(info.kit.filter((slot) => slot !== KIT_EMPTY)).toEqual(info.slots.map((s) => s.slot))
    for (const { file } of info.slots) {
      expect(await library.get(files[file.toLowerCase()])).toBeDefined()
    }
  })
})
