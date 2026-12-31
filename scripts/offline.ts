/**
 * Writes the service worker, `dist/sw.js` (`src/lib/offline/service-worker.ts`), with the list of
 * files it keeps for offline use. The list is read from what the build wrote, so it holds each file
 * exactly as it is deployed.
 */
import { createHash } from 'node:crypto'
import fs from 'node:fs/promises'
import path from 'node:path'
import { build as bundle, type Plugin } from 'vite'

import type { OfflineBuild } from '../src/lib/offline/service-worker.ts'

const WORKER = 'sw.js'
const PLACEHOLDER = 'OFFLINE_BUILD'

/** Read by Cloudflare rather than served, or no use to the app. */
const NOT_SERVED = /^\/(_headers|_redirects|sw\.js)$|\.(map|md)$/

/** The address Cloudflare and Vite's preview serve a built file at. */
function addressOf(file: string): string {
  if (file === 'index.html') return '/'
  return `/${file.replace(/\.html$/, '')}`
}

/** The lines of `_redirects` that serve another page in place: `from to 200`. */
export function readMoved(redirects: string): Record<string, string> {
  const rules = redirects
    .split('\n')
    .map((line) => line.trim().split(/\s+/))
    .filter(([from]) => from && !from.startsWith('#'))
  for (const [from, , status] of rules) {
    if (status !== '200') throw new Error(`The service worker can't follow _redirects' ${from}`)
  }
  return Object.fromEntries(rules.map(([from, to]) => [from, to]))
}

/** Describes a build from its files, by their path in `dist`, and the bundled worker's code. */
export function describeBuild(
  files: ReadonlyMap<string, Uint8Array>,
  worker: string,
): OfflineBuild {
  const text = (name: string) => new TextDecoder().decode(files.get(name))
  const served = [...files]
    .map(([file, bytes]) => ({ address: addressOf(file), bytes }))
    .filter(({ address }) => !NOT_SERVED.test(address))
    .sort((a, b) => (a.address < b.address ? -1 : 1))
  const isEngine = ({ address }: { address: string }) => address.startsWith('/amy/')
  const kept = {
    files: served
      .filter((file) => !isEngine(file))
      .map(({ address, bytes }): [string, string] => [
        address,
        `sha256-${createHash('sha256').update(bytes).digest('base64')}`,
      ]),
    moved: readMoved(text('_redirects')),
    engine: served.filter(isEngine).map(({ address }) => address),
  }
  // The headers count too: they are kept with each page, so a change to them needs a new cache.
  const version = createHash('sha256')
    .update(JSON.stringify([kept, worker, text('_headers')]))
    .digest('hex')
    .slice(0, 16)
  return { version, ...kept }
}

async function readFiles(folder: string): Promise<Map<string, Uint8Array>> {
  const entries = await fs.readdir(folder, { recursive: true, withFileTypes: true })
  const files = new Map<string, Uint8Array>()
  for (const entry of entries) {
    if (!entry.isFile() || entry.name.startsWith('.')) continue
    const file = path.join(entry.parentPath, entry.name)
    files.set(path.relative(folder, file).split(path.sep).join('/'), await fs.readFile(file))
  }
  return files
}

/** Bundles the worker by itself: what it shares with the page mustn't become a file of its own. */
async function bundleWorker(root: string): Promise<string> {
  const result = await bundle({
    root,
    configFile: false,
    publicDir: false,
    logLevel: 'error',
    resolve: { alias: { '@': path.join(root, 'src') } },
    build: {
      write: false,
      rolldownOptions: {
        input: path.join(root, 'src/service-worker.ts'),
        output: { format: 'iife' },
      },
    },
  })
  const [output] = [result].flat()
  if (!output || !('output' in output)) throw new Error('The service worker was not built')
  const [chunk, ...rest] = output.output
  if (rest.length > 0) throw new Error('The service worker should be one file')
  if (chunk.code.split(PLACEHOLDER).length !== 2) {
    throw new Error(`The service worker should name ${PLACEHOLDER} once`)
  }
  return chunk.code
}

export function offlineWorker(): Plugin {
  let root = ''
  let off = false
  return {
    name: 'md7:offline-worker',
    apply: 'build',
    enforce: 'post',
    configResolved(config) {
      root = config.root
      off = config.env.VITE_OFFLINE === 'off'
    },
    writeBundle: {
      order: 'post',
      sequential: true,
      async handler({ dir }) {
        if (!dir) return
        const worker = await bundleWorker(root)
        const build = off ? null : describeBuild(await readFiles(dir), worker)
        await fs.writeFile(
          path.join(dir, WORKER),
          worker.replace(PLACEHOLDER, () => JSON.stringify(build)),
        )
      },
    },
  }
}
