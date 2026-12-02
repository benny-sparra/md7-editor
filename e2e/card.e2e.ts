/**
 * Card journeys with the real File System Access code running against a seeded card in OPFS
 * (`?emulator=0`).
 */
import { expect, test } from '@playwright/test'
import { brokenCard, typicalCard } from '../src/test/fixtures/cards.ts'
import { md7Wav } from '../src/test/fixtures/wav.ts'
import { seedCard } from './support/card.ts'
import { readCardFile } from './support/opfs.ts'

interface SavedSlot {
  slot: number
  file: string
  sample_rate_hz: number
  channels: number
  frames: number
  duration_ms: number
}

test('opens a card, imports a WAV, assigns it to a slot and a key, and saves', async ({ page }) => {
  await seedCard(page, typicalCard())
  await page.goto('/?emulator=0#card')

  await page.getByRole('button', { name: 'Open card' }).click()
  await expect(page.getByText(/No problems found/)).toBeVisible()

  await page.getByRole('link', { name: 'Samples' }).click()
  await page.getByLabel('Choose files').setInputFiles({
    name: 'Snare Hit.wav',
    mimeType: 'audio/wav',
    buffer: Buffer.from(md7Wav(4800)),
  })
  const library = page.getByRole('list', { name: 'Library samples' })
  await expect(library.getByText('Snare Hit', { exact: true })).toBeVisible()
  await expect(page.getByRole('combobox', { name: 'Slot for Snare Hit' })).toHaveValue('267')
  await library.getByRole('button', { name: 'Add to slot' }).click()
  await expect(page.getByRole('button', { name: 'Clear slot 267' })).toBeVisible()

  await page.getByRole('link', { name: 'Kit' }).click()
  await page.getByRole('button', { name: 'G4: Empty' }).click()
  await page.getByRole('combobox', { name: 'Slot on G4' }).selectOption('267')
  await expect(page.getByRole('button', { name: 'G4: Snare Hit.wav' })).toBeVisible()

  await expect(page.getByText('Unsaved changes')).toBeVisible()
  await page.getByRole('button', { name: 'Save to card' }).click()
  await expect(page.getByText('Unsaved changes')).toBeHidden()

  const manifest = await readCardFile(page, 'typical', 'load_info.json')
  const saved = JSON.parse(manifest ?? '{}') as {
    version: number
    kit: number[]
    slots: SavedSlot[]
  }
  expect(saved.version).toBe(3)
  expect(saved.kit[7]).toBe(267)
  expect(saved.slots.find((slot) => slot.slot === 267)).toMatchObject({
    file: 'samples/Snare Hit.wav',
    sample_rate_hz: 48_000,
    channels: 1,
    frames: 4800,
    duration_ms: 100,
  })
  const numbers = saved.slots.map((slot) => slot.slot)
  expect(numbers).toEqual(numbers.toSorted((a, b) => a - b))
  // Written the way the firmware's cJSON prints it (ref 06 §6).
  expect(manifest).toMatch(/^{\n\t"version":\t3,\n\t"trim_unit":\t"frames",/)
  expect(await readCardFile(page, 'typical', 'samples/Snare Hit.wav')).not.toBeNull()
})

test('opens a broken card, shows its issues, fixes some and saves', async ({ page }) => {
  await seedCard(page, brokenCard())
  await page.goto('/?emulator=0')

  await page.getByRole('button', { name: 'Open card' }).click()
  const errors = page.getByRole('region', { name: /Errors: won’t work on the MD-7/ })
  await expect(errors).toBeVisible()
  await expect(page.getByRole('region', { name: /Warnings/ })).toBeVisible()
  await expect(page.getByRole('region', { name: /^Notes/ })).toBeVisible()
  await expect(errors.getByText('The file missing/GONE.wav isn’t on the card.')).toBeVisible()
  await expect(
    errors.getByText(/extensible header\. The MD-7 shows it as valid, but it plays silent/),
  ).toBeVisible()

  await page.getByRole('button', { name: 'Remove the leftover file' }).click()
  await expect(page.getByRole('button', { name: 'Remove the leftover file' })).toBeHidden()
  expect(await readCardFile(page, 'broken', 'load_info.json.tmp')).toBeNull()

  await page.getByRole('button', { name: 'Clear slot 259' }).click()
  await expect(errors.getByText('The file missing/GONE.wav isn’t on the card.')).toBeHidden()
  await page.getByRole('button', { name: 'Reset trim' }).first().click()

  await page.getByRole('button', { name: 'Save to card' }).click()
  await expect(page.getByText('Unsaved changes')).toBeHidden()

  const saved = JSON.parse((await readCardFile(page, 'broken', 'load_info.json')) ?? '{}') as {
    slots: { slot: number; start: number; end: number }[]
  }
  expect(saved.slots.map((slot) => slot.slot)).not.toContain(259)
  expect(saved.slots.find((slot) => slot.slot === 260)).toMatchObject({ start: 0, end: 0 })

  // The manifest kept in the browser before the first save can be restored.
  await expect(page.getByRole('button', { name: 'Restore' })).toBeVisible()
})
