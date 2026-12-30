import { describe, expect, it } from 'vitest'

import headers from '../../public/_headers?raw'
import indexHtml from '../../index.html?raw'

// Cloudflare sends the headers in public/_headers. Each value is held here exactly, so loosening
// the policy, or a new remote origin, is a deliberate change made in both places.
const expectedPolicy = {
  'default-src': ["'self'"],
  'base-uri': ["'none'"],
  'object-src': ["'none'"],
  'frame-ancestors': ["'none'"],
  'frame-src': ["'none'"],
  'form-action': ["'self'"],
  'script-src': [
    "'self'",
    "'wasm-unsafe-eval'",
    'https://static.cloudflareinsights.com/beacon.min.js',
  ],
  'script-src-attr': ["'none'"],
  'connect-src': ["'self'", 'https://cloudflareinsights.com'],
  'style-src': ["'self'"],
  'style-src-attr': ["'unsafe-inline'"],
  'img-src': ["'self'", 'data:'],
  'font-src': ["'self'"],
  'media-src': ["'self'"],
  'worker-src': ["'self'"],
  'upgrade-insecure-requests': [],
}

const expectedHeaders = {
  'Content-Security-Policy': null,
  'X-Content-Type-Options': 'nosniff',
  'Strict-Transport-Security': 'max-age=86400',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Cross-Origin-Embedder-Policy': 'require-corp',
  'Permissions-Policy':
    'midi=(self), camera=(), microphone=(self), geolocation=(), usb=(), serial=(), hid=(), bluetooth=(), payment=()',
}

/** The headers of each rule in a `_headers` file, keyed by its path pattern. */
function parseHeaders(text: string) {
  const rules = new Map<string, Map<string, string>>()
  let current: Map<string, string> | undefined
  for (const line of text.split('\n')) {
    if (!line.trim() || line.trimStart().startsWith('#')) continue
    if (!/^\s/.test(line)) {
      current = new Map()
      rules.set(line.trim(), current)
      continue
    }
    const colon = line.indexOf(':')
    current?.set(line.slice(0, colon).trim(), line.slice(colon + 1).trim())
  }
  return rules
}

function parsePolicy(value: string) {
  return Object.fromEntries(
    value
      .split(';')
      .map((part) => part.trim().split(/\s+/))
      .filter(([name]) => name)
      .map(([name, ...sources]) => [name, sources]),
  )
}

const rules = parseHeaders(headers)
const everyRoute = rules.get('/*') ?? new Map<string, string>()
const policy = parsePolicy(everyRoute.get('Content-Security-Policy') ?? '')
const allowed = (directive: keyof typeof expectedPolicy) =>
  policy[directive] ?? policy['default-src'] ?? []

describe('security headers', () => {
  it('sends exactly the expected headers on every route', () => {
    const sent = Object.fromEntries(everyRoute)
    expect(sent).toEqual({
      ...expectedHeaders,
      'Content-Security-Policy': sent['Content-Security-Policy'],
    })
  })

  it('sends the expected Content Security Policy', () => {
    expect(policy).toEqual(expectedPolicy)
  })

  it('has browsers ask for the service worker every time, so they see a new one', () => {
    expect(Object.fromEntries(rules.get('/sw.js') ?? [])).toEqual({ 'Cache-Control': 'no-cache' })
  })

  it('loads nothing from index.html that the policy blocks', () => {
    const page = new DOMParser().parseFromString(indexHtml, 'text/html')
    const handlers = [...page.querySelectorAll('*')]
      .flatMap((element) => element.getAttributeNames())
      .filter((name) => name.startsWith('on'))
    expect(page.querySelectorAll('style')).toHaveLength(0)
    expect(handlers).toEqual([])
    expect(page.querySelectorAll('script').length).toBeGreaterThan(0)
    expect(page.querySelectorAll('script:not([src])'), 'inline script').toHaveLength(0)
    const remoteStyles = [...page.querySelectorAll('link[rel~="stylesheet" i]')]
      .map((link) => link.getAttribute('href') ?? '')
      .filter((href) => /^(https?:)?\/\//i.test(href))
      .map((href) => new URL(href, 'https://localhost').origin)
    expect(allowed('style-src')).toEqual(expect.arrayContaining(remoteStyles))
  })
})
