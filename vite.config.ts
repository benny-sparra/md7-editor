import { configDefaults, defineConfig } from 'vitest/config'
import type { Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import fs from 'node:fs'
import path from 'node:path'

import { offlineWorker } from './scripts/offline.ts'
import { prerenderScreens } from './scripts/prerender.ts'

/** The only branch that may be deployed: Cloudflare Workers Builds publishes every build it makes. */
const productionBranch = 'main'

/**
 * Stops a Cloudflare Workers Builds build of any branch but `main`, which would otherwise replace
 * the live site with unmerged work (as happened to the FM1 editor). Only Workers Builds sets
 * `WORKERS_CI_BRANCH`, so local builds, CI and Playwright are unaffected.
 */
function deployBranchGuard(): Plugin {
  return {
    name: 'md7:deploy-branch-guard',
    apply: 'build',
    buildStart() {
      const branch = process.env.WORKERS_CI_BRANCH?.trim()
      if (branch && branch !== productionBranch) {
        this.error(
          `Cloudflare Workers Builds is building "${branch}", but only "${productionBranch}" may ` +
            'be deployed: every build it makes goes to the live site.',
        )
      }
    },
  }
}

/**
 * Cross-origin isolation, as `public/_headers` sends it in production: AMY's Audio Worklet shares
 * a WebAssembly.Memory with the page, which only an isolated page may do. The dev and preview
 * servers send the same two headers, or the feature would work only once deployed.
 */
const isolationHeaders = {
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Cross-Origin-Embedder-Policy': 'require-corp',
}

// https://vite.dev/config/
export default defineConfig(({ mode }) => {
  // Web MIDI needs a secure context, so `npm run dev` serves HTTPS with the mkcert certificate
  // from `npm run setup:https`.
  const keyPath = path.resolve(import.meta.dirname, '.cert/localhost-key.pem')
  const certPath = path.resolve(import.meta.dirname, '.cert/localhost.pem')
  // Tools that load this config (Knip) pass the `https` mode on machines with no certificate.
  const https =
    mode === 'https' && fs.existsSync(keyPath) && fs.existsSync(certPath)
      ? { key: fs.readFileSync(keyPath), cert: fs.readFileSync(certPath) }
      : undefined

  return {
    plugins: [react(), tailwindcss(), deployBranchGuard(), prerenderScreens(), offlineWorker()],
    preview: {
      host: '127.0.0.1',
      headers: isolationHeaders,
    },
    server: {
      https,
      headers: isolationHeaders,
    },
    resolve: {
      alias: {
        '@': path.resolve(import.meta.dirname, './src'),
      },
    },
    test: {
      // Agent worktrees under .claude/ hold other branches' tests, which must not run here, and
      // .amy-build/ holds Emscripten's own test files (scripts/build-amy.sh).
      exclude: [...configDefaults.exclude, '.claude/**', '.amy-build/**', 'e2e/**'],
      // Repairs the Node 26 / jsdom Web Storage collision. See the setup file.
      setupFiles: ['./src/test/web-storage.ts', './src/test/test-locale.ts'],
      // Making a page costs each test file half a second of CPU, more than most of `src/lib` takes to
      // test, so only what renders gets one. A file in `src/lib` that needs a page asks for it with
      // a `@vitest-environment jsdom` comment.
      projects: [
        {
          test: {
            name: 'lib',
            environment: 'node',
            include: ['src/lib/**/*.test.{ts,tsx}', '{conformance,scripts}/**/*.test.ts'],
          },
        },
        {
          test: {
            name: 'ui',
            environment: 'jsdom',
            include: ['src/**/*.test.{ts,tsx}'],
            exclude: ['src/lib/**'],
            setupFiles: ['./src/test/testing-library.ts'],
          },
        },
      ],
      coverage: {
        provider: 'v8',
        include: ['src/**/*.{ts,tsx}'],
        exclude: ['src/**/*.test.{ts,tsx}', 'src/test/**', 'src/**/*.d.ts'],
        reporter: ['text-summary', 'html', 'json-summary'],
      },
    },
  }
})
