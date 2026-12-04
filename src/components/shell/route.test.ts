import { describe, expect, it } from 'vitest'

import { SCREEN_PATHS } from '@/components/shell/route'
import redirects from '../../../public/_redirects?raw'

// Cloudflare serves the editor only for the paths public/_redirects rewrites; any other path gets
// public/404.html. A screen missing from the file would 404 when opened from a link or reload.
const rewritten = redirects
  .split('\n')
  .filter((line) => line.trim() && !line.startsWith('#'))
  .map((line) => line.trim().split(/\s+/))

describe('screen addresses on Cloudflare', () => {
  it('rewrites every screen to the editor, and nothing else', () => {
    expect(rewritten.map(([from]) => from)).toEqual(SCREEN_PATHS.map((route) => `/${route}`))
    for (const [, to, status] of rewritten) {
      expect(to).toBe('/')
      expect(status).toBe('200')
    }
  })
})
