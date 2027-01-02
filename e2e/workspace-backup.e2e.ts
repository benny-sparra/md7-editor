/**
 * Backing up everything in the browser and restoring it in another (docs/plan/workspace-backup.md):
 * the second ends up holding the same records and the same audio, byte for byte, and a file that
 * isn't a backup changes nothing.
 */
import { readFile } from 'node:fs/promises'

import { expect, test, type Page } from '@playwright/test'
import { zipSync } from 'fflate'
import { typicalCard } from '../src/test/fixtures/cards.ts'
import { makeWav } from '../src/test/fixtures/wav.ts'
import { seedCard } from './support/card.ts'
import { closeImport, openImport } from './support/samples.ts'
import { backToPatches } from './support/patches.ts'
import { openCardAsSet } from './support/sets.ts'

/** Everything the workspace keeps: each database record, and the hash of each audio file. */
function workspaceOf(page: Page) {
  return page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open('md7-editor')
      request.addEventListener('success', () => resolve(request.result))
      request.addEventListener('error', () => reject(new Error(String(request.error))))
    })
    const records: Record<string, unknown[]> = {}
    for (const store of db.objectStoreNames) {
      records[store] = await new Promise((resolve, reject) => {
        const request = db.transaction(store).objectStore(store).getAll()
        request.addEventListener('success', () =>
          // How often a set was saved isn't part of it.
          resolve(request.result.map((record) => ({ ...record, revision: undefined }))),
        )
        request.addEventListener('error', () => reject(new Error(String(request.error))))
      })
    }
    db.close()

    const audio: Record<string, string> = {}
    const root = await navigator.storage.getDirectory()
    const samples = await root.getDirectoryHandle('samples', { create: true })
    // TypeScript's DOM library leaves out a directory's `values()`.
    type Folder = { values(): AsyncIterable<FileSystemHandle> }
    for await (const folder of (samples as unknown as Folder).values()) {
      for await (const handle of (folder as unknown as Folder).values()) {
        const bytes = await (await (handle as FileSystemFileHandle).getFile()).arrayBuffer()
        const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))
        audio[`${folder.name}/${handle.name}`] = digest.join()
      }
    }
    return { records, audio }
  })
}

const settingsButton = (page: Page) => page.getByRole('button', { name: 'Editor settings' })
const storage = (page: Page) => page.getByRole('region', { name: 'Local storage' })

/** Opens the settings and presses Restore backup… from the keyboard, then picks `file`. */
async function chooseBackup(page: Page, file: { name: string; buffer: Buffer }) {
  await settingsButton(page).click()
  await storage(page).getByRole('button', { name: 'Restore backup…' }).focus()
  const chooser = page.waitForEvent('filechooser')
  await page.keyboard.press('Enter')
  await (await chooser).setFiles({ ...file, mimeType: 'application/zip' })
}

test('restores a backup in another browser, down to the last byte', async ({ page, browser }) => {
  await seedCard(page, typicalCard())
  await page.goto('/?emulator=0')
  await expect(page.getByRole('radio', { name: 'My first set' })).toBeChecked()
  await openCardAsSet(page)

  // A sample that needs converting, so its original and MD-7 copy differ, with a tag.
  await page.getByRole('link', { name: 'Samples' }).click()
  await openImport(page)
  await page.getByRole('textbox', { name: 'Tag every file in this import' }).fill('Found sound')
  await page.getByLabel('Choose files').setInputFiles({
    name: 'Door.wav',
    mimeType: 'audio/wav',
    buffer: Buffer.from(makeWav({ frames: 4_800, bitsPerSample: 24 })),
  })
  await expect(page.getByRole('list', { name: 'Import queue' })).toContainText('Door')
  await closeImport(page)

  // An edited, starred patch.
  await page.getByRole('link', { name: 'Synth' }).click()
  await page.getByRole('button', { name: 'Edit sound' }).click()
  const settings = page.getByRole('region', { name: 'Settings of Juno A11 Brass Set 1' })
  await settings.getByRole('slider').first().press('ArrowUp')
  await backToPatches(page)
  await page.getByRole('button', { name: 'Favourite Juno A11 Brass Set 1' }).click()
  await expect
    .poll(async () => (await workspaceOf(page)).records.patchMeta)
    .toEqual([expect.objectContaining({ favourite: true, juno: expect.any(String) })])
  await expect
    .poll(async () => JSON.stringify((await workspaceOf(page)).records.samples))
    .toContain('Found sound')

  const download = page.waitForEvent('download')
  await settingsButton(page).click()
  await storage(page).getByRole('button', { name: 'Back up' }).click()
  const saved = await download
  expect(saved.suggestedFilename()).toMatch(/^MD7-backup-\d{4}-\d\d-\d\d-\d{4}\.zip$/)
  await expect(page.getByText(/^Backed up to MD7-backup-/)).toBeVisible()
  const file = { name: saved.suggestedFilename(), buffer: await readFile(await saved.path()) }
  const before = await workspaceOf(page)
  expect(before.records.sets).toHaveLength(2)

  // A clean profile, which makes its own example set on its first visit.
  const context = await browser.newContext()
  const other = await context.newPage()
  await other.goto('/?emulator=0')
  await expect(other.getByRole('radio', { name: 'My first set' })).toBeChecked()

  await chooseBackup(other, file)
  const dialog = other.getByRole('dialog', { name: 'Restore a backup' })
  await expect(dialog.getByRole('listitem')).toHaveText([
    `${before.records.samples.length} samples`,
    '2 sets',
    '1 patch with a star, tag or edit',
  ])
  await expect(dialog.getByRole('button', { name: 'Close' })).toBeFocused()
  await dialog.getByRole('button', { name: 'Restore' }).click()

  await expect(other.getByRole('status').filter({ hasText: 'Backup restored.' })).toBeVisible()
  await expect(other.getByRole('list', { name: 'Your sets' }).getByRole('radio')).toHaveCount(2)
  await expect(other.getByRole('radio', { name: 'typical', exact: true })).toBeChecked()
  expect(await workspaceOf(other)).toEqual(before)

  // Restoring it again finds everything already there.
  await chooseBackup(other, file)
  await dialog.getByRole('button', { name: 'Restore' }).click()
  await expect(dialog).toHaveCount(0)
  await expect(other.getByRole('status').filter({ hasText: 'Backup restored.' })).toBeVisible()
  expect(await workspaceOf(other)).toEqual(before)
  await context.close()
})

test('refuses a zip that is not a backup, and a damaged one, changing nothing', async ({
  page,
}) => {
  await page.goto('/?emulator=0')
  await expect(page.getByRole('radio', { name: 'My first set' })).toBeChecked()

  const download = page.waitForEvent('download')
  await settingsButton(page).click()
  await storage(page).getByRole('button', { name: 'Back up' }).click()
  const backup = await readFile(await (await download).path())
  const before = await workspaceOf(page)

  const zip = Buffer.from(zipSync({ 'load_info.json': new TextEncoder().encode('{}') }))
  await chooseBackup(page, { name: 'kit.zip', buffer: zip })
  await expect(page.getByRole('alert')).toContainText(
    'The file isn’t a backup made by this editor.',
  )
  await expect(settingsButton(page)).toBeFocused()

  // The record at the end of the file, where a cut-short download would lose it.
  const damaged = Buffer.from(backup)
  damaged[backup.lastIndexOf('"activeSet"')] ^= 1
  await chooseBackup(page, { name: 'backup.zip', buffer: damaged })
  await expect(page.getByRole('alert')).toContainText('The file is damaged or incomplete.')
  await expect(page.getByRole('dialog', { name: 'Restore a backup' })).toHaveCount(0)
  expect(await workspaceOf(page)).toEqual(before)
})
