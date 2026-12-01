import { configDefaults, defineConfig } from 'vitest/config'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import fs from 'node:fs'
import path from 'node:path'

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
    plugins: [react(), tailwindcss()],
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
