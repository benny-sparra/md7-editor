// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest'

import { PRERENDERED_ROUTES, renderScreen } from './prerender'

afterEach(() => {
  vi.unstubAllGlobals()
})

// The build draws these without a browser, so anything a screen reads from one as it first draws
// fails here rather than on deploy.
describe('first frames', () => {
  it.each(PRERENDERED_ROUTES)('draws %s without a browser', async (route) => {
    const html = await renderScreen(route)
    expect(html).toContain('<nav aria-label="Screens"')
    expect(html).toContain('<main id="main"')
    // The security policy blocks inline scripts and style elements.
    expect(html).not.toMatch(/<(script|style)\b/)
  })

  it('has Home’s welcome in it, in English whatever machine builds it', async () => {
    vi.stubGlobal('navigator', { languages: ['fr'] })
    expect(await renderScreen('home')).toContain('Welcome to the MD-7 Editor')
  })
})
