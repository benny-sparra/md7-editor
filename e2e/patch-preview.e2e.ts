/** Hearing Juno and DX7 patches in the browser, with no MD-7, and editing a Juno one. */
import { expect, test, type Page } from '@playwright/test'

/**
 * Stands in for AMY's `amy.js`, keeping the messages sent to it: a test can't hear audio, and
 * what reaches the engine says what would be heard.
 */
const STUB = `
var amyModule = async () => {
  window.amyMessages = []
  return {
    cwrap: (name) => (...args) => {
      if (name === 'amy_sysclock') return 1
      if (name === 'amy_add_message') window.amyMessages.push(args[0])
    },
  }
}
`

const sent = (page: Page) =>
  page.evaluate(() => (window as unknown as { amyMessages?: string[] }).amyMessages ?? [])
const patches = async (page: Page) =>
  (await sent(page)).filter((message) => message.startsWith('K1024u'))

const PATCH = 'Juno A11 Brass Set 1'

test('edits a Juno patch and plays the edit, which a reload keeps', async ({ page }) => {
  const fetched: string[] = []
  page.on('request', (request) => {
    if (request.url().includes('/amy/')) fetched.push(new URL(request.url()).pathname)
  })
  await page.route('**/amy/9c739c7/amy.js', (route) =>
    route.fulfill({ contentType: 'text/javascript', body: STUB }),
  )
  await page.goto('/?emulator=0')
  await page.getByRole('link', { name: 'Patches' }).click()
  const play = page.getByRole('button', { name: `Play ${PATCH}` })
  await expect(play).toBeEnabled()
  // The engine waits for the first Play.
  expect(fetched).toEqual([])

  await play.click()
  const stop = page.getByRole('row', { name: PATCH }).getByRole('button', { name: 'Stop' })
  await expect(stop).toHaveAttribute('aria-pressed', 'true')
  // Three notes, then the button is Play again.
  await expect(play).toHaveAttribute('aria-pressed', 'false')
  expect(fetched).toEqual(['/amy/9c739c7/amy.js'])
  expect((await sent(page)).slice(2, 5)).toEqual(['i1K1024iv4Z', 'i1n48l1Z', 'i1n48l0Z'])
  const [factory] = await patches(page)

  await page.getByRole('button', { name: `${PATCH}: settings and tags` }).click()
  const panel = page.getByRole('region', { name: `Settings of ${PATCH}` })
  const cutoff = panel.getByRole('group', { name: 'VCF' }).getByRole('slider', { name: 'Cutoff' })
  await cutoff.focus()
  await page.keyboard.press('Home')
  await expect(cutoff).toHaveValue('0')
  await page.keyboard.press('ArrowUp')
  await expect(cutoff).toHaveValue('1')
  const range = panel.getByRole('radiogroup', { name: 'Range' })
  await range.getByRole('radio', { name: '16′' }).focus()
  await page.keyboard.press('End')
  await expect(range.getByRole('radio', { name: '4′' })).toBeChecked()

  await play.click()
  await expect.poll(async () => (await patches(page)).length).toBe(2)
  expect((await patches(page))[1]).not.toBe(factory)

  await page.reload()
  await page.getByRole('button', { name: `${PATCH}: settings and tags` }).click()
  await expect(cutoff).toHaveValue('1')
  await expect(range.getByRole('radio', { name: '4′' })).toBeChecked()

  await panel.getByRole('button', { name: 'Reset to factory' }).click()
  await page
    .getByRole('dialog', { name: `Reset ${PATCH}?` })
    .getByRole('button', { name: 'Reset to factory' })
    .click()
  await expect(range.getByRole('radio', { name: '16′' })).toBeChecked()
  await expect(panel).toBeFocused()
})

test('plays a DX7 patch from the keyboard', async ({ page }) => {
  await page.route('**/amy/9c739c7/amy.js', (route) =>
    route.fulfill({ contentType: 'text/javascript', body: STUB }),
  )
  await page.goto('/?emulator=0')
  await page.getByRole('link', { name: 'Patches' }).click()
  const play = page.getByRole('button', { name: 'Play DX7 BRASS 1' })
  await play.focus()
  await page.keyboard.press('Enter')
  await expect.poll(async () => (await sent(page)).includes('i1n48l1Z')).toBe(true)
  // The algorithm osc follows the note.
  expect((await patches(page))[0]).toContain('f440,1,0,1,0,')
})

test('starts the real engine on Play', async ({ page }) => {
  await page.goto('/?emulator=0')
  await page.getByRole('link', { name: 'Patches' }).click()
  const engine = page.waitForResponse('**/amy/9c739c7/amy.wasm')
  const play = page.getByRole('button', { name: `Play ${PATCH}` })
  await play.click()
  expect((await engine).ok()).toBe(true)
  await expect(page.getByText('Loading the synth…')).toBeHidden({ timeout: 15_000 })
  await expect(page.getByRole('alert')).toHaveCount(0)
  await expect(play).toHaveAttribute('aria-pressed', 'false')
})
