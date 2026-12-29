import { defineConfig, devices } from '@playwright/test'

export default defineConfig({
  forbidOnly: Boolean(process.env.CI),
  fullyParallel: true,
  globalSetup: './scripts/playwright-setup.ts',
  outputDir: 'test-results',
  reporter: process.env.CI ? 'github' : 'list',
  retries: process.env.CI ? 2 : 0,
  testDir: './e2e',
  testMatch: '**/*.e2e.ts',
  timeout: 30_000,
  workers: process.env.CI ? 2 : 4,
  use: {
    baseURL: 'http://127.0.0.1:4173',
    locale: 'en-GB',
    screenshot: 'only-on-failure',
    // Files a service worker answers with never reach `page.route`. offline.e2e.ts allows it.
    serviceWorkers: 'block',
    trace: 'retain-on-failure',
    video: 'retain-on-failure',
  },
  // Chromium first (docs/plan/README.md §2): every journey runs there. Firefox has no directory
  // picker, so it only runs journeys tagged @smoke, such as the app loading.
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'] } },
    { name: 'firefox', grep: /@smoke/, use: { ...devices['Desktop Firefox'] } },
  ],
  webServer: {
    command: 'npm run preview -- --host 127.0.0.1 --port 4173 --strictPort',
    // Reusing whatever already serves the port could test an older build, so it is opt-in.
    reuseExistingServer: process.env.PLAYWRIGHT_REUSE_SERVER === 'true',
    url: 'http://127.0.0.1:4173',
  },
})
