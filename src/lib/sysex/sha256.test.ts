import { describe, expect, it } from 'vitest'
import { sha256Sync } from '@/lib/sysex/sha256'

describe('sha256Sync', () => {
  it('agrees with the platform for lengths around the block edges', async () => {
    for (const length of [0, 1, 55, 56, 57, 63, 64, 65, 119, 120, 1000]) {
      const data = Uint8Array.from({ length }, (_, i) => (i * 7 + length) % 256)
      const expected = new Uint8Array(await crypto.subtle.digest('SHA-256', data))
      expect(sha256Sync(data), `length ${length}`).toEqual(expected)
    }
  })
})
