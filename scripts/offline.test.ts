import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

import { describeBuild, readMoved } from './offline.ts'

const bytes = (text: string) => new TextEncoder().encode(text)
const files = (changes: Record<string, string> = {}) =>
  new Map(
    Object.entries({
      'index.html': 'home',
      'kit.html': 'kit',
      '404.html': 'missing',
      'assets/fr-abc.js': 'french',
      'amy/abc/amy.js': 'engine',
      'amy/abc/README.md': 'notes',
      'sw.js': 'worker',
      _headers: '/*',
      _redirects: '# Old\n/card / 200\n',
      ...changes,
    }).map(([file, text]) => [file, bytes(text)]),
  )

describe('describeBuild', () => {
  it('lists each file at the address it is served from, with its hash', () => {
    const build = describeBuild(files(), 'worker')
    expect(build.files.map(([address]) => address)).toEqual([
      '/',
      '/404',
      '/assets/fr-abc.js',
      '/kit',
    ])
    // printf home | openssl dgst -sha256 -binary | base64
    expect(build.files[0]![1]).toBe('sha256-TqFAWIFQdzzjqs54au739ASc4QD6ZJyU+73blg8dqUI=')
    expect(build.moved).toEqual({ '/card': '/' })
    expect(build.engine).toEqual(['/amy/abc/amy.js'])
  })

  it('has a new version for any change to the files, the worker or the headers', () => {
    const versions = [
      describeBuild(files(), 'worker'),
      describeBuild(files({ 'kit.html': 'kit 2' }), 'worker'),
      describeBuild(files({ _headers: '/* 2' }), 'worker'),
      describeBuild(files({ _redirects: '/card /kit 200' }), 'worker'),
      describeBuild(files(), 'worker 2'),
    ].map(({ version }) => version)
    expect(new Set(versions).size).toBe(versions.length)
    expect(describeBuild(files(), 'worker').version).toBe(versions[0])
  })
})

describe('readMoved', () => {
  it('reads the site’s own redirects', () => {
    expect(readMoved(readFileSync('public/_redirects', 'utf8'))).toEqual({
      '/card': '/',
      '/monitor': '/kit',
      '/sound': '/patches',
    })
  })

  it('refuses a rule the worker doesn’t follow', () => {
    expect(() => readMoved('/old /new 301')).toThrow('/old')
  })
})
