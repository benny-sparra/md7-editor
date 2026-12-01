import { execFile } from 'node:child_process'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { promisify } from 'node:util'

/** Keep automated browsers out of macOS's protected personal Firefox app-data directory. */
export default async function setupBrowserHome() {
  if (process.platform !== 'darwin' || process.env.CFFIXED_USER_HOME) return

  // Firefox 157 still consults its app-data directory even with Playwright's separate -profile.
  // https://github.com/microsoft/playwright/issues/42768 — fixed upstream in Firefox 158.
  const browserHome = await mkdtemp(path.join(tmpdir(), 'md7-playwright-home-'))
  process.env.CFFIXED_USER_HOME = browserHome
  return async () => {
    delete process.env.CFFIXED_USER_HOME
    // macOS adds deny-delete ACLs to Documents/Downloads even inside this disposable home.
    await promisify(execFile)('chmod', ['-RN', browserHome])
    await rm(browserHome, { recursive: true, force: true })
  }
}
