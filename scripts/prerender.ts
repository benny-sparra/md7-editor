/**
 * Puts each screen's first frame in its HTML (`src/prerender.tsx`), and gives each screen a page of
 * its own, `kit.html` for `/kit`, that also asks for the screen's chunks straight away instead of
 * after the main one has run. Cloudflare and Vite's preview serve those pages at the screens'
 * addresses. The dev server is unaffected.
 */
import { createServer, type Plugin, type Rolldown } from 'vite'

/** The modules each screen loads, as `src/components/shell/screens.ts` imports them. */
const SCREEN_MODULES: Record<string, readonly string[]> = {
  home: ['sets/sets-screen'],
  samples: ['samples/import-dialog', 'samples/samples-screen'],
  kit: ['samples/import-dialog', 'kit/kit-screen'],
  patches: ['patches/patches-screen'],
  effects: ['gated/gated-screen'],
  settings: ['params/params-screen'],
}

interface Prerender {
  PRERENDERED_ROUTES: readonly string[]
  renderScreen: (route: string) => Promise<string>
}

const ROOT = '<div id="root"></div>'

/** The files of the chunks holding `modules`, with everything they import. */
function chunkFiles(bundle: Rolldown.OutputBundle, modules: readonly string[]): string[] {
  const files = new Set<string>()
  const add = (file: string) => {
    const chunk = bundle[file]
    if (files.has(file) || chunk?.type !== 'chunk') return
    files.add(file)
    chunk.imports.forEach(add)
  }
  for (const module of modules) {
    const start = Object.values(bundle).find(
      (chunk) =>
        chunk.type === 'chunk' &&
        chunk.moduleIds.some((id) => id.endsWith(`/src/components/${module}.tsx`)),
    )
    if (!start) throw new Error(`No chunk holds src/components/${module}.tsx`)
    add(start.fileName)
  }
  return [...files]
}

export function prerenderScreens(): Plugin {
  let root = ''
  return {
    name: 'md7:prerender-screens',
    apply: 'build',
    enforce: 'post',
    configResolved(config) {
      root = config.root
    },
    generateBundle: {
      order: 'post',
      async handler(_options, bundle) {
        const page = bundle['index.html']
        if (page?.type !== 'asset') return
        const html = String(page.source)
        if (!html.includes(ROOT)) throw new Error(`index.html has no ${ROOT}`)

        const server = await createServer({
          root,
          logLevel: 'error',
          appType: 'custom',
          server: { middlewareMode: true, hmr: false, ws: false, watch: null },
          optimizeDeps: { noDiscovery: true },
        })
        try {
          const app = (await server.ssrLoadModule('/src/prerender.tsx')) as Prerender
          for (const route of app.PRERENDERED_ROUTES) {
            const preloads = chunkFiles(bundle, SCREEN_MODULES[route] ?? [])
              .filter((file) => !html.includes(file))
              .map((file) => `<link rel="modulepreload" crossorigin href="/${file}">`)
            const frame = await app.renderScreen(route)
            // Inert until main.tsx has drawn the app: nothing in the frame answers yet.
            const source = html
              .replace('</head>', () => `  ${preloads.join('\n    ')}\n  </head>`)
              .replace(ROOT, () => `<div id="root" inert>${frame}</div>`)
            if (route === 'home') page.source = source
            else this.emitFile({ type: 'asset', fileName: `${route}.html`, source })
          }
        } finally {
          await server.close()
        }
      },
    },
  }
}
