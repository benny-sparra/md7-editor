import { expect, test } from '@playwright/test'
import { firmwareExampleCard } from '../src/test/fixtures/cards.ts'
import { seedCard } from './support/card.ts'

test('seeds a fixture card that the directory picker returns', async ({ page }) => {
  const fixture = firmwareExampleCard()
  await seedCard(page, fixture)
  await page.goto('/?emulator=0')

  const seen = await page.evaluate(async () => {
    const picker = (
      window as unknown as { showDirectoryPicker: () => Promise<FileSystemDirectoryHandle> }
    ).showDirectoryPicker
    const card = await picker()
    const manifest = await (await card.getFileHandle('load_info.json')).getFile()
    const kits = await card.getDirectoryHandle('kits')
    const kick = await (
      await (await kits.getDirectoryHandle('808')).getFileHandle('KICK_808.wav')
    ).getFile()
    return { manifest: await manifest.text(), kickBytes: kick.size }
  })

  const [, manifest] = fixture.files[0]
  const [, kick] = fixture.files[1]
  expect(seen.manifest).toBe(manifest)
  expect(seen.kickBytes).toBe((kick as Uint8Array).length)
})
