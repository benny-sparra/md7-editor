/**
 * Record a sample (docs/plan/recording.md) with Chromium's own fake input: record a take, trim it
 * and save it, under the headers the live site sends, which is what lets the worklet load and the
 * microphone be asked for.
 */
import { readFileSync } from 'node:fs'

import { expect, test, type Page } from '@playwright/test'

test.use({
  permissions: ['microphone'],
  launchOptions: {
    args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'],
  },
})

/** Serves the page with `public/_headers`, which the preview server doesn't read. */
async function sendLiveHeaders(page: Page) {
  const text = readFileSync(new URL('../public/_headers', import.meta.url), 'utf8')
  const everyRoute = text.slice(text.indexOf('\n/*\n') + 4).split('\n\n')[0]
  const headers = Object.fromEntries(
    everyRoute.split('\n').map((line) => {
      const colon = line.indexOf(':')
      return [line.slice(0, colon).trim(), line.slice(colon + 1).trim()]
    }),
  )
  // The preview server has no https to upgrade to.
  headers['Content-Security-Policy'] = headers['Content-Security-Policy'].replace(
    /;\s*upgrade-insecure-requests/,
    '',
  )
  await page.route('**/*', async (route) => {
    if (route.request().resourceType() !== 'document') return route.fallback()
    const response = await route.fetch()
    return route.fulfill({ response, headers: { ...response.headers(), ...headers } })
  })
}

/** Counts the audio tracks still on, which is what the browser's recording mark shows. */
const watchTracks = (page: Page) =>
  page.addInitScript(() => {
    const tracks: MediaStreamTrack[] = []
    const { mediaDevices } = navigator
    const ask = mediaDevices.getUserMedia.bind(mediaDevices)
    mediaDevices.getUserMedia = async (constraints) => {
      const stream = await ask(constraints)
      tracks.push(...stream.getTracks())
      return stream
    }
    Object.assign(window, {
      liveTracks: () => tracks.filter((track) => track.readyState === 'live').length,
      askedTracks: () => tracks.length,
    })
  })
const count = (page: Page, name: 'liveTracks' | 'askedTracks') =>
  page.evaluate((key) => (window as unknown as Record<string, () => number>)[key](), name)

const recordDialog = (page: Page) => page.getByRole('dialog', { name: 'Record a sample' })

async function startRecording(page: Page) {
  await sendLiveHeaders(page)
  await watchTracks(page)
  await page.goto('/samples?emulator=0')
  const open = page.getByRole('button', { name: 'Record…' })
  await expect(open).toBeVisible()
  // Nothing asks for the microphone until Record is pressed.
  expect(await count(page, 'askedTracks')).toBe(0)
  await open.click()
  const dialog = recordDialog(page)
  const record = dialog.getByRole('button', { name: 'Record', exact: true })
  await expect(record).toBeFocused()
  return dialog
}

test('records a take, trims it and saves it to the Library', async ({ page }) => {
  const errors: string[] = []
  page.on('console', (message) => message.type() === 'error' && errors.push(message.text()))
  const dialog = await startRecording(page)
  // The fake input beeps once a second, so the meter leaves the floor.
  await expect(dialog.getByRole('meter').first()).not.toHaveAttribute('aria-valuenow', '-60')
  const bar = dialog.getByRole('meter').first().locator('div')
  await expect
    .poll(() => bar.evaluate((element) => element.getBoundingClientRect().width))
    .toBeGreaterThan(20)
  await expect(dialog.getByRole('combobox', { name: 'Input' })).toBeEnabled()

  await dialog.getByRole('textbox', { name: 'Name' }).fill('Synth stab')
  await dialog.getByRole('button', { name: 'Record', exact: true }).click()
  await expect(dialog.getByRole('timer')).toContainText('0:02')
  await dialog.getByRole('button', { name: 'Stop' }).click()

  const editor = page.getByRole('dialog', { name: /Synth stab/ })
  await expect(editor).toBeVisible()
  await expect(dialog).toBeHidden()
  expect(await count(page, 'liveTracks')).toBe(0)
  expect(errors.filter((text) => /Content Security|permissions policy/i.test(text))).toEqual([])

  // Trim: select all, bring the start in, crop to what's selected, and save.
  await editor.getByRole('button', { name: 'Select all' }).click()
  await editor.getByRole('slider', { name: 'Selection start' }).focus()
  await page.keyboard.press('PageUp')
  await editor
    .getByRole('toolbar', { name: 'Edit tools' })
    .getByRole('button', { name: 'Crop' })
    .click()
  await editor.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(editor).toBeHidden()

  // The take and its trimmed copy are both in the Library, and outlast a reload.
  await page.reload()
  await page.getByRole('tab', { name: /^Library/ }).click()
  await expect(
    page.getByRole('group', { name: 'Samples' }).getByRole('radio', { name: /^Synth stab/ }),
  ).toHaveCount(2)

  // Sound came through: the stored take isn't silence, and is the length it was recorded for.
  const take = await page.evaluate(async () => {
    const root = await navigator.storage.getDirectory()
    const folder = await root.getDirectoryHandle('samples')
    let longest = { seconds: 0, peak: 0 }
    for await (const entry of (
      folder as unknown as { values: () => AsyncIterable<FileSystemDirectoryHandle> }
    ).values()) {
      const file = await (await entry.getFileHandle('md7.wav')).getFile()
      const view = new DataView(await file.arrayBuffer())
      let peak = 0
      for (let at = 44; at + 1 < view.byteLength; at += 2) {
        peak = Math.max(peak, Math.abs(view.getInt16(at, true)))
      }
      const seconds = (view.byteLength - 44) / view.getUint32(28, true)
      if (seconds > longest.seconds) longest = { seconds, peak }
    }
    return longest
  })
  expect(take.seconds).toBeGreaterThan(2)
  expect(take.peak).toBeGreaterThan(1000)
})

test('asks before a take is lost, and lets the microphone go', async ({ page }) => {
  const dialog = await startRecording(page)
  await dialog.getByRole('button', { name: 'Record', exact: true }).click()
  await expect(dialog.getByRole('timer')).toContainText('0:01')

  // However often Escape is pressed, the take goes on until it's discarded in words.
  for (let press = 0; press < 5; press++) await page.keyboard.press('Escape')
  await expect(page.locator('dialog[open]', { hasText: 'Record a sample' })).toBeVisible()
  expect(await count(page, 'liveTracks')).toBe(1)

  const ask = page.getByRole('dialog', { name: 'Discard this take?' })
  if (!(await ask.isVisible())) await dialog.getByRole('button', { name: 'Close' }).click()
  await ask.getByRole('button', { name: 'Keep the take' }).click()
  await expect(ask).toBeHidden()
  await dialog.getByRole('button', { name: 'Close' }).click()
  await ask.getByRole('button', { name: 'Discard take' }).click()
  await expect(dialog).toBeHidden()
  expect(await count(page, 'liveTracks')).toBe(0)
  await expect(page.getByRole('button', { name: 'Record…' })).toBeFocused()
})

test('goes on recording over another screen, and comes back to Samples with the take', async ({
  page,
}) => {
  await sendLiveHeaders(page)
  await page.goto('/kit?emulator=0')
  await page.getByRole('link', { name: 'Samples' }).click()
  await page.getByRole('button', { name: 'Record…' }).click()
  const dialog = recordDialog(page)
  await dialog.getByRole('button', { name: 'Record', exact: true }).click()
  await page.goBack()
  await expect(page).toHaveURL(/\/kit/)
  await expect(dialog.getByRole('timer')).toContainText('0:01')
  await dialog.getByRole('button', { name: 'Stop' }).click()
  await expect(page).toHaveURL(/\/samples/)
  await expect(page.getByRole('dialog', { name: /Take 1/ })).toBeVisible()
})
