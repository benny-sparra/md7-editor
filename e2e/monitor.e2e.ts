/** The MD-7 link (Kit screen and editor settings), driven by the emulator's virtual MD-7 (`?emulator=1`). */
import { readFile } from 'node:fs/promises'

import { expect, test } from '@playwright/test'

test('plays kit keys from the computer keyboard', async ({ page }) => {
  await page.goto('/kit?emulator=1')
  const pad = page.getByRole('button', { name: /^E4:/ })
  await expect(pad).toHaveAttribute('aria-keyshortcuts', /^D /)
  await page.keyboard.down('d')
  await expect(pad).toHaveClass(/key-cap-lit/)
  await expect(pad).toHaveAttribute('aria-pressed', 'true')
  await page.keyboard.up('d')
  await expect(pad).not.toHaveClass(/key-cap-lit/)
})

test('plays the kit along with the virtual MD-7, cutting each sample at release', async ({
  page,
}) => {
  // Count the sample voices started and stopped.
  await page.addInitScript(() => {
    const counts = { start: 0, stop: 0 }
    Object.assign(window, { kitVoices: counts })
    const prototype = AudioBufferSourceNode.prototype
    for (const name of ['start', 'stop'] as const) {
      const original = Reflect.get(prototype, name) as (...args: unknown[]) => void
      Reflect.set(prototype, name, function (this: AudioBufferSourceNode, ...args: unknown[]) {
        counts[name]++
        Reflect.apply(original, this, args)
      })
    }
  })
  const voices = () =>
    page.evaluate(
      () => (window as unknown as { kitVoices: { start: number; stop: number } }).kitVoices,
    )

  await page.goto('/kit?emulator=1')
  await expect(page.getByText('MD-7 connected')).toBeVisible()
  await expect(page.getByRole('radio', { name: 'Computer' })).toBeChecked()
  await page.getByRole('button', { name: 'Virtual MD-7', exact: true }).click()
  const panel = page.getByRole('complementary', { name: 'Virtual MD-7' })

  await panel.getByRole('button', { name: 'Virtual MD-7 key C4' }).hover()
  await page.mouse.down()
  await expect.poll(voices).toEqual({ start: 1, stop: 0 })
  await page.mouse.up()
  await expect.poll(voices).toEqual({ start: 1, stop: 1 })

  // With the sound coming from the MD-7, the keys only light here.
  await page.getByRole('radio', { name: 'MD-7', exact: true }).check()
  await panel.getByRole('button', { name: 'Virtual MD-7 key C4' }).hover()
  await page.mouse.down()
  await expect(page.getByRole('button', { name: /^C4:/ })).toHaveClass(/key-cap-lit/)
  await page.mouse.up()
  expect((await voices()).start).toBe(1)
})

test('lights kit keys the virtual MD-7 plays and logs them', async ({ page }) => {
  await page.goto('/kit?emulator=1')
  await expect(page.getByText('MD-7 connected')).toBeVisible()
  await page.getByRole('button', { name: 'Virtual MD-7', exact: true }).click()

  const panel = page.getByRole('complementary', { name: 'Virtual MD-7' })
  const pad = page.getByRole('button', { name: /^E4:/ })
  await panel.getByRole('button', { name: 'Virtual MD-7 key E4' }).hover()
  await page.mouse.down()
  await expect(pad).toHaveClass(/key-cap-lit/)
  await page.mouse.up()
  await expect(pad).not.toHaveClass(/key-cap-lit/)

  // Keyboard on the virtual panel plays keys too.
  await panel.getByRole('button', { name: 'Virtual MD-7 key C5' }).focus()
  await page.keyboard.down('Space')
  await expect(page.getByRole('button', { name: /^C5:/ })).toHaveClass(/key-cap-lit/)
  await page.keyboard.up('Space')

  // The link's details live in the editor settings.
  await page.getByRole('button', { name: 'Editor settings' }).click()
  const settings = page.getByRole('dialog', { name: 'Settings' })
  await expect(settings.getByRole('status')).toHaveText('Connected: listening to the MD-7.')
  await page.keyboard.press('Escape')
  await expect(settings).toBeHidden()

  // The message log opens from the footer.
  await page.getByRole('button', { name: /^MIDI log/ }).click()
  const log = page.getByRole('dialog', { name: 'MIDI message log' })
  await expect(log.getByText('Note on E4, velocity 100')).toBeVisible()
  await expect(log.getByText('Note off E4')).toBeVisible()

  // The log saves as a JSON capture for the hardware pass.
  const saved = page.waitForEvent('download')
  await log.getByRole('button', { name: 'Save as JSON' }).click()
  const download = await saved
  expect(download.suggestedFilename()).toMatch(/^md7-midi-\d{8}-\d{6}\.json$/)
  const capture = JSON.parse(await readFile(await download.path(), 'utf8'))
  expect(capture.input).toBe('MD-7 MIDI + HID')
  expect(capture.messages).toContainEqual(expect.arrayContaining([0x90, 64, 100]))
  await page.keyboard.press('Escape')
  await expect(log).toBeHidden()

  // The virtual MD-7 window drags by its title bar.
  const bar = panel.getByRole('heading', { name: 'Virtual MD-7' })
  const before = await panel.boundingBox()
  await bar.hover()
  await page.mouse.down()
  await page.mouse.move(200, 120, { steps: 4 })
  await page.mouse.up()
  const after = await panel.boundingBox()
  expect(after?.x).not.toBe(before?.x)
})

test('moves the sound to a connected MD-7 from the keyboard', async ({ page }) => {
  await page.goto('/kit?emulator=1')
  await expect(page.getByText('MD-7 connected')).toBeVisible()
  const computer = page.getByRole('radio', { name: 'Computer' })
  await computer.press('ArrowRight')
  await expect(page.getByRole('radio', { name: 'MD-7', exact: true })).toBeChecked()
})
