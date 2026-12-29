/**
 * Serves a build as Cloudflare does (`docs/deployment.md`): `_headers`, `_redirects`, pages without
 * their `.html`, and `404.html` for the rest. Unlike Vite's preview it can put a new version in
 * place of the one before, and go away.
 */
import { execFile } from 'node:child_process'
import { existsSync, readFileSync, statSync } from 'node:fs'
import { createServer, type OutgoingHttpHeaders } from 'node:http'
import type { AddressInfo } from 'node:net'
import path from 'node:path'
import { promisify } from 'node:util'
import { readMoved } from '../../scripts/offline.ts'

const TYPES: Record<string, string> = {
  '.css': 'text/css',
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.wasm': 'application/wasm',
  '.webmanifest': 'application/manifest+json',
  '.woff2': 'font/woff2',
}

/** The headers `_headers` gives an address. */
function headersFor(rules: string, address: string): OutgoingHttpHeaders {
  const headers: OutgoingHttpHeaders = {}
  let matches = false
  for (const line of rules.split('\n')) {
    if (!line.trim() || line.startsWith('#')) continue
    if (/^\S/.test(line)) {
      const rule = line.trim()
      matches = rule.endsWith('*') ? address.startsWith(rule.slice(0, -1)) : address === rule
    } else if (matches) {
      const colon = line.indexOf(':')
      headers[line.slice(0, colon).trim()] = line.slice(colon + 1).trim()
    }
  }
  return headers
}

export interface Site {
  url: string
  /** Puts another build in this one's place. */
  deploy: (folder: string) => void
  /** Stops answering, as when the connection goes. */
  stop: () => Promise<void>
}

export async function serveSite(folder: string): Promise<Site> {
  let root = path.resolve(folder)
  const read = (name: string) => readFileSync(path.join(root, name), 'utf8')
  const isFile = (file: string) =>
    file.startsWith(root + path.sep) && existsSync(file) && statSync(file).isFile()

  const server = createServer((request, response) => {
    const { pathname } = new URL(request.url ?? '/', 'http://site.test')
    const address = readMoved(read('_redirects'))[pathname] ?? pathname
    const named = path.join(root, address === '/' ? 'index.html' : address)
    const file = [named, `${named}.html`].find(isFile)
    const found = file ?? path.join(root, '404.html')
    response.writeHead(file ? 200 : 404, {
      'Cache-Control': 'public, max-age=0, must-revalidate',
      'Content-Type': TYPES[path.extname(found)] ?? 'application/octet-stream',
      ...headersFor(read('_headers'), pathname),
    })
    response.end(readFileSync(found))
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  return {
    url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    deploy: (next) => (root = path.resolve(next)),
    stop: () =>
      new Promise((resolve) => {
        server.close(() => resolve())
        server.closeAllConnections()
      }),
  }
}

/** Builds the app into `folder`, with another Vite config or with build variables set. */
export async function buildSite(
  folder: string,
  { config, env = {} }: { config?: string; env?: Record<string, string> },
): Promise<void> {
  await promisify(execFile)(
    process.execPath,
    [
      'node_modules/vite/bin/vite.js',
      'build',
      '--outDir',
      folder,
      '--logLevel',
      'error',
      ...(config ? ['--config', config] : []),
    ],
    // Playwright's own NODE_ENV would otherwise reach the build.
    { env: { ...process.env, NODE_ENV: 'production', ...env } },
  )
}
