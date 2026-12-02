/**
 * Puts a fixture SD card in the browser without real hardware or a native picker.
 *
 * `seedCard(page, fixture)` must run before `page.goto`. On every page load it writes the fixture's
 * files into OPFS under `fixture-cards/<name>/` and replaces `window.showDirectoryPicker` with one
 * that resolves to that folder once the files are written. The app's File System Access code then
 * runs unchanged against a real `FileSystemDirectoryHandle`.
 */
import type { Page } from '@playwright/test'
import type { CardFixture } from '../../src/test/fixtures/cards.ts'

interface SeedFile {
  path: string
  base64: string
}

const toBase64 = (data: Uint8Array | string) =>
  Buffer.from(typeof data === 'string' ? new TextEncoder().encode(data) : data).toString('base64')

/** Runs in the page, so it must not use anything from this module's scope. */
async function installCard({ name, files }: { name: string; files: SeedFile[] }) {
  const ready = (async () => {
    const root = await navigator.storage.getDirectory()
    const cards = await root.getDirectoryHandle('fixture-cards', { create: true })
    await cards.removeEntry(name, { recursive: true }).catch(() => undefined)
    const card = await cards.getDirectoryHandle(name, { create: true })
    for (const file of files) {
      const parts = file.path.split('/')
      const fileName = parts.pop() ?? ''
      let folder = card
      for (const part of parts) folder = await folder.getDirectoryHandle(part, { create: true })
      const handle = await folder.getFileHandle(fileName, { create: true })
      const writable = await handle.createWritable()
      await writable.write(Uint8Array.from(atob(file.base64), (char) => char.charCodeAt(0)))
      await writable.close()
    }
    return card
  })()
  Object.defineProperty(window, 'showDirectoryPicker', {
    configurable: true,
    value: () => ready,
  })
}

export async function seedCard(page: Page, fixture: CardFixture): Promise<void> {
  const files = fixture.files.map(([path, data]) => ({ path, base64: toBase64(data) }))
  await page.addInitScript(installCard, { name: fixture.name, files })
}
