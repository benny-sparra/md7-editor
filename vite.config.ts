import { configDefaults, defineConfig } from 'vitest/config'
import type { Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import fs from 'node:fs'
import path from 'node:path'

/**
 * GitHub Pages serves `404.html` for any path it has no file for. Screens are addressed by path
 * (`/kit`), so the 404 page is the app itself: a copy of `index.html`, which then reads the path.
 */
function pagesFallback(): Plugin {
  let outDir = 'dist'
  return {
    name: 'md7:pages-404',
    apply: 'build',
    configResolved(config) {
      outDir = path.resolve(config.root, config.build.outDir)
    },
    closeBundle() {
      fs.copyFileSync(path.join(outDir, 'index.html'), path.join(outDir, '404.html'))
    },
  }
}

// https://vite.dev/config/
export default defineConfig(({ mode }) => {
  // Web MIDI needs a secure context, so `npm run dev` serves HTTPS with the mkcert certificate
  // from `npm run setup:https`.
  const https =
    mode === 'https'
      ? {
          key: fs.readFileSync(path.resolve(import.meta.dirname, '.cert/localhost-key.pem')),
          cert: fs.readFileSync(path.resolve(import.meta.dirname, '.cert/localhost.pem')),
        }
      : undefined

  return {
    // A GitHub Pages project site lives under the repository's name: build it with
    // `BASE_PATH=/md7-editor/ npm run build`. Local builds and the dev server use the root.
    base: process.env.BASE_PATH ?? '/',
    plugins: [react(), tailwindcss(), pagesFallback()],
    preview: {
      host: '127.0.0.1',
    },
    server: {
      https,
    },
    resolve: {
      alias: {
        '@': path.resolve(import.meta.dirname, './src'),
      },
    },
    test: {
      environment: 'jsdom',
      // Agent worktrees under .claude/ hold other branches' tests, which must not run here.
      exclude: [...configDefaults.exclude, '.claude/**', 'e2e/**'],
      // Repairs the Node 26 / jsdom Web Storage collision. See the setup file.
      setupFiles: ['./src/test/web-storage.ts', './src/test/test-locale.ts'],
      coverage: {
        provider: 'v8',
        include: ['src/**/*.{ts,tsx}'],
        exclude: ['src/**/*.test.{ts,tsx}', 'src/test/**', 'src/**/*.d.ts'],
        reporter: ['text-summary', 'html', 'json-summary'],
      },
    },
  }
})
