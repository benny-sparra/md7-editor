/**
 * Card journeys with the real File System Access code running against a seeded card in OPFS
 * (`?emulator=0`).
 */
import { expect, test } from '@playwright/test'
import { unzipSync } from 'fflate'
import { readFile } from 'node:fs/promises'
import { brokenCard, typicalCard } from '../src/test/fixtures/cards.ts'
import { md7Wav } from '../src/test/fixtures/wav.ts'
import { seedCard } from './support/card.ts'
import { readCardFile } from './support/opfs.ts'
import { applyToCard, expectUpToDate, openCardAsSet } from './support/sets.ts'

interface SavedSlot {
  slot: number
  file: string
  sample_rate_hz: number
  channels: number
  frames: number
  duration_ms: number
}

test('opens a card as a set, imports a WAV, assigns it to a slot and a key, and applies', async ({
  page,
}) => {
  await seedCard(page, typicalCard())
  await page.goto('/?emulator=0')
  await openCardAsSet(page)
  await expectUpToDate(page)
  await expect(page.getByRole('region', { name: 'Card checks' })).toBeHidden()

  await page.getByRole('link', { name: 'Samples' }).click()
  await page.getByRole('tab', { name: 'Import' }).click()
  await page.getByLabel('Choose files').setInputFiles({
    name: 'Snare Hit.wav',
    mimeType: 'audio/wav',
    buffer: Buffer.from(md7Wav(4800)),
  })
  await page.getByRole('tab', { name: /^Library/ }).click()
  // The Library also holds the card's own samples; the one just imported is picked.
  const library = page.getByRole('group', { name: 'Library samples' })
  await expect(library.getByRole('radio', { name: /^Snare Hit/ })).toBeChecked()
  await expect(page.getByRole('combobox', { name: 'Slot for Snare Hit' })).toHaveValue('267')
  await page.getByRole('button', { name: 'Add to slot' }).click()
  await page.getByRole('tab', { name: 'Slots' }).click()
  await page.getByRole('button', { name: 'Slot 267 actions' }).click()
  await expect(page.getByRole('menuitem', { name: 'Clear slot' })).toBeVisible()
  await page.keyboard.press('Escape')

  await page.getByRole('link', { name: 'Pads' }).click()
  await page.getByRole('button', { name: 'G4: Empty' }).click()
  await page.getByRole('button', { name: 'Put slot 267, Snare Hit.wav, on G4' }).click()
  await expect(page.getByRole('button', { name: 'G4: Snare Hit.wav' })).toBeVisible()

  await applyToCard(page)

  const manifest = await readCardFile(page, 'typical', 'load_info.json')
  const saved = JSON.parse(manifest ?? '{}') as {
    version: number
    kit: number[]
    slots: SavedSlot[]
  }
  expect(saved.version).toBe(3)
  expect(saved.kit[7]).toBe(267)
  expect(saved.slots.find((slot) => slot.slot === 267)).toMatchObject({
    file: 'Snare Hit.wav',
    sample_rate_hz: 48_000,
    channels: 1,
    frames: 4800,
    duration_ms: 100,
  })
  const numbers = saved.slots.map((slot) => slot.slot)
  expect(numbers).toEqual(numbers.toSorted((a, b) => a - b))
  // Written the way the firmware's cJSON prints it (ref 06 §6).
  expect(manifest).toMatch(/^{\n\t"version":\t3,\n\t"trim_unit":\t"frames",/)
  expect(await readCardFile(page, 'typical', 'Snare Hit.wav')).not.toBeNull()
})

test('opens a broken card, shows its issues, fixes some in its set and applies', async ({
  page,
}) => {
  await seedCard(page, brokenCard())
  await page.goto('/?emulator=0')

  // Importing the card opens it; its problems show beneath the sets.
  await openCardAsSet(page)
  const cardChecks = page.getByRole('region', { name: 'Card checks' })
  const errors = cardChecks.getByRole('group', { name: /Errors: won’t work on the MD-7/ })
  await expect(errors).toBeVisible()
  await expect(cardChecks.getByRole('group', { name: /Warnings/ })).toBeVisible()
  await expect(cardChecks.getByRole('group', { name: /^Notices: good to know/ })).toBeVisible()
  await expect(errors.getByText('The file missing/GONE.wav isn’t on the card.')).toBeVisible()
  await expect(
    errors.getByText(/extensible header\. The MD-7 shows it as valid, but it plays silent/),
  ).toBeVisible()

  // Severities are coloured from the theme tokens, which differ from each other and from the text.
  const colours = await page.evaluate(() => {
    const root = getComputedStyle(document.documentElement)
    const tokens = ['error', 'warning', 'info'].map((name) =>
      root.getPropertyValue(`--color-${name}`).trim(),
    )
    const badge = document.querySelector('.text-error')
    const probe = document.createElement('span')
    probe.style.color = 'var(--color-error)'
    document.body.append(probe)
    const expected = getComputedStyle(probe).color
    probe.remove()
    return {
      tokens,
      badge: badge && getComputedStyle(badge).color,
      expected,
      text: getComputedStyle(document.body).color,
    }
  })
  expect(colours.tokens.every(Boolean)).toBe(true)
  expect(new Set(colours.tokens).size).toBe(3)
  expect(colours.badge).toBe(colours.expected)
  expect(colours.badge).not.toBe(colours.text)

  // The first write of the session downloads a backup zip of the card as it was.
  const download = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Remove the leftover file' }).click()
  await expect(page.getByRole('button', { name: 'Remove the leftover file' })).toBeHidden()
  const zip = await download
  expect(zip.suggestedFilename()).toMatch(/^broken-backup-\d{4}-\d{2}-\d{2}-\d{4}\.zip$/)
  const files = unzipSync(await readFile(await zip.path()))
  expect(Object.keys(files)).toContain('load_info.json')
  expect(Object.keys(files)).toContain('MIC_TAKE_01.WAV')
  expect(Object.keys(files)).not.toContain('load_info.json.tmp')
  await expect(page.getByText(/the card was backed up to broken-backup-/)).toBeVisible()
  expect(await readCardFile(page, 'broken', 'load_info.json.tmp')).toBeNull()

  // The card's set has checks of its own that fix the set; the card's catch up once it's applied.
  await page.getByRole('link', { name: 'Home' }).click()
  await page.getByRole('button', { name: /problems to look at$/ }).click()
  const checks = page.getByRole('region', { name: 'Set checks' })
  await checks.getByRole('button', { name: 'Clear slot 259' }).click()
  await expect(checks.getByRole('button', { name: 'Clear slot 259' })).toBeHidden()
  await checks.getByRole('button', { name: 'Reset trim' }).first().click()

  await applyToCard(page)
  await expect(errors.getByText('The file missing/GONE.wav isn’t on the card.')).toBeHidden()

  const saved = JSON.parse((await readCardFile(page, 'broken', 'load_info.json')) ?? '{}') as {
    slots: { slot: number; start: number; end: number }[]
  }
  expect(saved.slots.map((slot) => slot.slot)).not.toContain(259)
  expect(saved.slots.find((slot) => slot.slot === 260)).toMatchObject({ start: 0, end: 0 })

  // The manifest kept in the browser before the first apply can be restored from the settings.
  await page.getByRole('button', { name: 'Editor settings' }).click()
  const settings = page.getByRole('dialog', { name: 'Settings' })
  await expect(settings.getByRole('button', { name: 'Restore' })).toBeVisible()
})

test('imports WAVs and puts them in free slots from the tray', async ({ page }) => {
  await seedCard(page, typicalCard())
  await page.goto('/?emulator=0')
  await openCardAsSet(page)

  await page.getByRole('link', { name: 'Samples' }).click()
  await page.getByRole('tab', { name: 'Import' }).click()
  await page.getByRole('checkbox', { name: 'Trim silence at both ends' }).check()

  await page.getByLabel('Choose files').setInputFiles([
    { name: 'Kick.wav', mimeType: 'audio/wav', buffer: Buffer.from(md7Wav(4800)) },
    { name: 'Hat.wav', mimeType: 'audio/wav', buffer: Buffer.from(md7Wav(2400)) },
  ])
  const tray = page.getByRole('list', { name: 'Import queue' })
  await expect(tray.getByText('Ready as-is')).toHaveCount(2)
  await page.getByRole('button', { name: 'Add 2 to free slots' }).click()
  await expect(page.getByText('Added 2 samples to the set.')).toBeVisible()

  await page.getByRole('tab', { name: 'Slots' }).click()
  await page.getByRole('button', { name: 'Slot 267 actions' }).click()
  await expect(page.getByRole('menuitem', { name: 'Clear slot' })).toBeVisible()
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: 'Slot 268 actions' }).click()
  await expect(page.getByRole('menuitem', { name: 'Clear slot' })).toBeVisible()
  await page.keyboard.press('Escape')

  // A second batch goes from the tray straight onto empty pads.
  await page.getByRole('tab', { name: 'Import' }).click()
  await page.getByRole('button', { name: 'Clear finished' }).click()
  await page
    .getByLabel('Choose files')
    .setInputFiles([{ name: 'Clap.wav', mimeType: 'audio/wav', buffer: Buffer.from(md7Wav(1200)) }])
  await page.getByRole('button', { name: 'Add 1 to a free slot' }).click()
  await page.getByRole('button', { name: 'Put on pads' }).click()
  await expect(page.getByRole('main')).toBeFocused()
  await expect(
    page.getByRole('toolbar', { name: 'Pads' }).getByRole('button', { name: /: Clap\.wav$/ }),
  ).toBeVisible()
})

test('choosing a row menu item hands focus back to its trigger without a page error', async ({
  page,
}) => {
  const errors: Error[] = []
  page.on('pageerror', (error) => errors.push(error))
  await seedCard(page, typicalCard())
  await page.goto('/?emulator=0')
  await openCardAsSet(page)
  await page.getByRole('link', { name: 'Samples' }).click()

  // Hiding the menu returns focus to the kebab while the menu is mid-toggle.
  const trigger = page.getByRole('button', { name: 'Slot 258 actions' })
  await trigger.click()
  await page.getByRole('menuitem', { name: 'Add to favourites' }).click()
  await expect(trigger).toBeFocused()

  // Edit… leads the menu, so step down to the favourite item.
  await page.keyboard.press('Enter')
  await expect(page.getByRole('menuitem', { name: 'Edit…' })).toBeFocused()
  await page.keyboard.press('ArrowDown')
  await expect(page.getByRole('menuitem', { name: 'Remove from favourites' })).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(trigger).toBeFocused()
  // The kebab has no tooltip of its own, so none is left open over the row.
  await expect(page.locator('.icon-tip:popover-open')).toHaveCount(0)

  expect(errors).toEqual([])
})
