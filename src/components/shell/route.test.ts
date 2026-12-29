import { describe, expect, it } from 'vitest'

import { SCREEN_PATHS } from '@/components/shell/route'
import { PRERENDERED_ROUTES } from '@/prerender'
import redirects from '../../../public/_redirects?raw'

// On Cloudflare each screen is served by its own page, kit.html for /kit (scripts/prerender.ts), and
// public/_redirects sends the old addresses to the pages that took over. Any other path gets
// public/404.html, so a screen in neither would 404 when opened from a link or reload.
const rewritten = redirects
  .split('\n')
  .filter((line) => line.trim() && !line.startsWith('#'))
  .map((line) => line.trim().split(/\s+/))
const pages = PRERENDERED_ROUTES.filter((route) => route !== 'home')

describe('screen addresses on Cloudflare', () => {
  it('gives every screen a page or a rewrite to one, and not both', () => {
    const served = [...pages, ...rewritten.map(([from]) => from!.slice(1))]
    expect(served.toSorted()).toEqual(SCREEN_PATHS.toSorted())
  })

  it('rewrites only to pages that exist, without redirecting', () => {
    for (const [, to, status] of rewritten) {
      expect(['/', ...pages.map((route) => `/${route}`)]).toContain(to)
      expect(status).toBe('200')
    }
  })
})
