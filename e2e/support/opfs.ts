import type { Page } from '@playwright/test'

/** Reads a file from a card seeded by `seedCard`, as text, or `null` if it isn't there. */
export async function readCardFile(page: Page, card: string, path: string) {
  return page.evaluate(
    async (target) => {
      const root = await navigator.storage.getDirectory()
      const cards = await root.getDirectoryHandle('fixture-cards')
      let folder = await cards.getDirectoryHandle(target.card)
      const parts = target.path.split('/')
      const name = parts.pop() ?? ''
      try {
        for (const part of parts) folder = await folder.getDirectoryHandle(part)
        return await (await (await folder.getFileHandle(name)).getFile()).text()
      } catch {
        return null
      }
    },
    { card, path },
  )
}
