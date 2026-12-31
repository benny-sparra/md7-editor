/**
 * Opening the editor with no connection, moving from one version of the site to the next, and
 * taking the service worker away. These run against `dist` and two more builds, served with the
 * site's own headers. Every other journey blocks service workers (playwright.config.ts).
 */
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { expect, test as base, type Page } from '@playwright/test'
import { KIT_EMPTY } from '../src/lib/card/types.ts'
import { buildSite, serveSite, type Site } from './support/site.ts'

// The extra builds are made once, by the first test of each worker.
const test = base.extend<{ site: Site }, { builds: { next: string; removal: string } }>({
  builds: [
    // oxlint-disable-next-line no-empty-pattern -- Playwright reads the fixtures from the pattern.
    async ({}, provide) => {
      const folder = await mkdtemp(path.join(tmpdir(), 'md7-builds-'))
      const builds = { next: path.join(folder, 'next'), removal: path.join(folder, 'removal') }
      await Promise.all([
        buildSite(builds.next, { config: 'e2e/support/next-version.config.ts' }),
        buildSite(builds.removal, { env: { VITE_OFFLINE: 'off' } }),
      ])
      await provide(builds)
      await rm(folder, { recursive: true, force: true })
    },
    { scope: 'worker', timeout: 60_000 },
  ],
  // oxlint-disable-next-line no-empty-pattern
  site: async ({}, provide) => {
    const site = await serveSite('dist')
    await provide(site)
    await site.stop()
  },
})
test.use({ serviceWorkers: 'allow' })
// One worker, so the builds are made once.
test.describe.configure({ mode: 'default' })

const welcome = (page: Page) => page.getByRole('heading', { name: 'Welcome to the MD-7 Editor' })
const nextWelcome = (page: Page) =>
  page.getByRole('heading', { name: 'Welcome to the next version' })
const newVersion = (page: Page) =>
  page.getByRole('status').filter({ hasText: 'A new version of the editor is ready' })
const loadIt = (page: Page) =>
  newVersion(page).getByRole('button', { name: 'Load new version' }).click()

/** Opens the editor and waits until the settings say it will open offline. */
async function openAndKeep(page: Page, site: Site) {
  await page.goto(site.url)
  await expect(page.getByRole('button', { name: /My first set/ }).first()).toBeVisible()
  await page.getByRole('button', { name: 'Editor settings' }).click()
  const settings = page.getByRole('dialog', { name: 'Settings' })
  await expect(settings.getByRole('region', { name: 'Offline use' })).toContainText(
    'The editor opens without a connection.',
  )
  await settings.getByRole('button', { name: 'Close' }).click()
}

/** Marks the page, so a reload shows. */
const mark = (page: Page) => page.evaluate(() => void Object.assign(window, { marked: true }))
const marked = (page: Page) => page.evaluate(() => 'marked' in window)

/** Has the browser look for a new version, as it does on each visit. */
const lookForUpdate = (page: Page) =>
  page.evaluate(async () => {
    await (await navigator.serviceWorker.ready).update()
  })

/** Clears the first pad, C4, on Pads. */
async function clearC4(page: Page) {
  await page.getByRole('link', { name: 'Pads' }).click()
  await page.getByRole('button', { name: /^C4: .+\.wav$/ }).focus()
  await page.keyboard.press('Delete')
  await expect(page.getByRole('button', { name: 'C4: Empty' })).toBeVisible()
}

/** What the browser's copy of the first set has on C4. */
const savedC4 = (page: Page) =>
  page.evaluate(async () => {
    const done = <T>(request: IDBRequest<T>) =>
      new Promise<T>((resolve, reject) => {
        request.addEventListener('success', () => resolve(request.result))
        request.addEventListener('error', () => reject(new Error(String(request.error))))
      })
    const db = await done(indexedDB.open('md7-editor'))
    const [set]: { info: { kit: number[] } }[] = await done(
      db.transaction('sets').objectStore('sets').getAll(),
    )
    db.close()
    return set?.info.kit[0]
  })

test('opens offline, edits a set and keeps the edit', async ({ page, context, site }) => {
  await openAndKeep(page, site)
  await context.setOffline(true)
  await site.stop()

  await page.reload()
  await expect(welcome(page)).toBeVisible()
  // The headers are kept too: without them the synth's audio worklet can't run.
  expect(await page.evaluate(() => crossOriginIsolated)).toBe(true)
  await expect(page.getByRole('radio', { name: /My first set/ })).toBeChecked()
  await clearC4(page)
  await expect.poll(() => savedC4(page)).toBe(KIT_EMPTY)
  await page.reload()
  await expect(page.getByRole('button', { name: 'C4: Empty' })).toBeVisible()

  // Screens not visited yet, an old address, a language not used yet, and no such page.
  await page.goto(`${site.url}/sound`)
  await expect(page.getByRole('heading', { level: 2, name: 'Synth' })).toBeVisible()
  await page.goto(`${site.url}/samples?emulator=1`)
  await expect(page.getByRole('searchbox', { name: 'Search samples' })).toBeVisible()
  await page.getByRole('button', { name: 'Editor settings' }).click()
  await page.getByRole('combobox', { name: 'Language' }).selectOption('fr')
  await expect(page.getByRole('navigation', { name: 'Écrans' })).toBeVisible()
  const missing = await page.goto(`${site.url}/nothing-here`)
  expect(missing!.status()).toBe(404)
  await expect(page.getByRole('heading', { name: 'Page not found' })).toBeVisible()
})

test('plays patches offline once one has been played', async ({ page, context, site }) => {
  await openAndKeep(page, site)
  const engine = () =>
    page.evaluate(async () =>
      (await (await caches.open('md7-engine')).keys()).map(({ url }) => new URL(url).pathname),
    )
  await page.getByRole('link', { name: 'Synth' }).click()
  const play = page.getByRole('button', { name: 'Play Juno A11 Brass Set 1' })
  await expect(play).toBeEnabled()
  expect(await engine()).toEqual([])

  const stop = page.getByRole('list', { name: 'Patches' }).getByRole('button', { name: 'Stop' })
  await play.click()
  await expect(stop).toBeVisible()
  await expect.poll(engine).toEqual(['/amy/9c739c7/amy.js', '/amy/9c739c7/amy.wasm'])

  await context.setOffline(true)
  await site.stop()
  await page.reload()
  await play.click()
  await expect(stop).toBeVisible()
})

test('can be installed', async ({ page, context, site }) => {
  await openAndKeep(page, site)
  const devtools = await context.newCDPSession(page)
  const { errors, data } = await devtools.send('Page.getAppManifest')
  expect(errors).toEqual([])
  const { icons } = JSON.parse(data!) as { icons: { src: string; sizes: string }[] }
  for (const { src, sizes } of icons) {
    const size = await page.evaluate(async (url) => {
      const image = await createImageBitmap(await (await fetch(url)).blob())
      return `${image.width}x${image.height}`
    }, src)
    expect(size, src).toBe(sizes)
  }
  const { installabilityErrors } = await devtools.send('Page.getInstallabilityErrors')
  expect(installabilityErrors).toEqual([])
})

test('offers a new version, and loads it only when asked', async ({ page, site, builds }) => {
  await openAndKeep(page, site)
  await mark(page)
  site.deploy(builds.next)
  await lookForUpdate(page)
  await expect(newVersion(page)).toBeVisible()

  // This page's files have gone from the site, but it still has every one of them.
  await clearC4(page)
  await page.getByRole('link', { name: 'Synth' }).click()
  await expect(page.getByRole('heading', { level: 2, name: 'Synth' })).toBeVisible()
  await page.getByRole('link', { name: 'Home' }).click()
  await expect(welcome(page)).toBeVisible()
  expect(await marked(page)).toBe(true)

  await loadIt(page)
  await expect(nextWelcome(page)).toBeVisible()
  await expect(newVersion(page)).toHaveCount(0)
  await page.getByRole('link', { name: 'Pads' }).click()
  await expect(page.getByRole('button', { name: 'C4: Empty' })).toBeVisible()
  // The version before has nothing left here.
  await expect.poll(() => page.evaluate(async () => (await caches.keys()).length)).toBe(1)
})

test('moves to the new version when the only tab is reloaded', async ({ page, site, builds }) => {
  await openAndKeep(page, site)
  site.deploy(builds.next)
  await lookForUpdate(page)
  await expect(newVersion(page)).toBeVisible()
  await page.reload()
  await expect(nextWelcome(page)).toBeVisible()
  await expect(newVersion(page)).toHaveCount(0)
})

test('leaves another tab as it is, and says when it can’t save any more', async ({
  page: other,
  context,
  site,
  builds,
}) => {
  await openAndKeep(other, site)
  await mark(other)
  const page = await context.newPage()
  await page.goto(site.url)
  await expect(welcome(page)).toBeVisible()
  site.deploy(builds.next)
  await lookForUpdate(page)
  await expect(newVersion(other)).toBeVisible()

  // An edit is under way in one tab as the other loads the new version, which has a newer database.
  await clearC4(other)
  await loadIt(page)
  await expect(nextWelcome(page)).toBeVisible()
  const dialog = other.getByRole('dialog', { name: 'This tab is out of date' })
  await expect(dialog).toBeVisible()
  expect(await marked(other)).toBe(true)
  await page.getByRole('link', { name: 'Pads' }).click()
  await expect(page.getByRole('button', { name: 'C4: Empty' })).toBeVisible()

  // The old tab still has its own version's files.
  await dialog.getByRole('button', { name: 'Close' }).click()
  await other.getByRole('link', { name: 'Synth' }).click()
  await expect(other.getByRole('heading', { level: 2, name: 'Synth' })).toBeVisible()
  await other
    .getByRole('alert')
    .filter({ hasText: 'This tab is out of date' })
    .getByRole('button', { name: 'Reload' })
    .click()
  await expect(other.getByRole('heading', { level: 2, name: 'Synth' })).toBeVisible()
  await other.getByRole('link', { name: 'Home' }).click()
  await expect(nextWelcome(other)).toBeVisible()
})

test('takes the service worker away, and leaves the sets', async ({ page, site, builds }) => {
  await openAndKeep(page, site)
  await clearC4(page)
  site.deploy(builds.removal)
  await lookForUpdate(page)
  const left = () =>
    page.evaluate(async () => [
      (await navigator.serviceWorker.getRegistrations()).length,
      (await caches.keys()).length,
    ])
  await expect.poll(left).toEqual([0, 0])

  await page.goto(`${site.url}/kit`)
  await expect(page.getByRole('button', { name: 'C4: Empty' })).toBeVisible()
  expect(await page.evaluate(() => navigator.serviceWorker.controller)).toBeNull()
  await page.getByRole('button', { name: 'Editor settings' }).click()
  await expect(page.getByRole('dialog', { name: 'Settings' })).toBeVisible()
  await expect(page.getByRole('region', { name: 'Offline use' })).toHaveCount(0)
  expect(await left()).toEqual([0, 0])
})
