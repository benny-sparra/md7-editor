/** Hearing patches in the browser, with no MD-7: Play, the keyboard, and editing a patch. */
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
  // The phrase, then the button is Play again.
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

test('holds notes on the keyboard for as long as a key or the pointer is down', async ({
  page,
}) => {
  await page.route('**/amy/9c739c7/amy.js', (route) =>
    route.fulfill({ contentType: 'text/javascript', body: STUB }),
  )
  await page.goto('/?emulator=0')
  await page.getByRole('link', { name: 'Patches' }).click()
  const toggle = page.getByRole('button', { name: 'Keyboard', exact: true })
  await toggle.click()
  const keyboard = page.getByRole('complementary', { name: 'Keyboard' })
  const key = (note: string) => keyboard.getByRole('button', { name: `Key ${note}`, exact: true })
  await expect(key('C4')).toBeFocused()
  await page.getByRole('button', { name: 'DX7 TAKE OFF: settings and tags' }).click()
  const notes = async () => (await sent(page)).filter((message) => /^i1n\d+l[01]Z$/.test(message))

  await key('C4').focus()
  await page.keyboard.down('Space')
  await expect.poll(notes).toEqual(['i1n60l1Z'])
  await expect(key('C4')).toHaveAttribute('data-held', 'true')
  await page.keyboard.up('Space')
  await expect.poll(notes).toEqual(['i1n60l1Z', 'i1n60l0Z'])

  await page.keyboard.press('ArrowRight')
  await page.keyboard.press('ArrowRight')
  await expect(key('D4')).toBeFocused()
  await page.keyboard.down('Enter')
  await expect.poll(async () => (await notes()).at(-1)).toBe('i1n62l1Z')
  await page.keyboard.up('Enter')
  await expect.poll(async () => (await notes()).at(-1)).toBe('i1n62l0Z')

  // The pointer holds the note even after sliding off the key.
  await key('E4').hover()
  await page.mouse.down()
  await expect.poll(async () => (await notes()).at(-1)).toBe('i1n64l1Z')
  await page.mouse.move(5, 5)
  await expect(key('E4')).toHaveAttribute('data-held', 'true')
  await page.mouse.up()
  await expect.poll(async () => (await notes()).at(-1)).toBe('i1n64l0Z')

  await keyboard.getByRole('button', { name: 'Octave up' }).click()
  await key('C5').focus()
  await page.keyboard.press('Space')
  await expect.poll(async () => (await notes()).slice(-2)).toEqual(['i1n72l1Z', 'i1n72l0Z'])
  // The computer keys play too, from anywhere in the window; Z moves them down an octave.
  await page.keyboard.down('a')
  await expect.poll(async () => (await notes()).at(-1)).toBe('i1n72l1Z')
  await page.keyboard.up('a')
  await expect.poll(async () => (await notes()).at(-1)).toBe('i1n72l0Z')
  await page.keyboard.press('z')
  await page.keyboard.down('w')
  await expect.poll(async () => (await notes()).at(-1)).toBe('i1n61l1Z')
  await page.keyboard.up('w')
  await expect.poll(async () => (await notes()).at(-1)).toBe('i1n61l0Z')
  // The patch was loaded once, for all of those.
  expect(await patches(page)).toHaveLength(1)

  // It floats over the other screens, moves with the arrow keys, and Escape closes it.
  await page.getByRole('link', { name: 'Home' }).click()
  await expect(keyboard).toBeVisible()
  const before = (await keyboard.boundingBox())!
  await keyboard.getByRole('button', { name: 'Move the Keyboard window' }).focus()
  await page.keyboard.press('ArrowUp')
  await expect.poll(async () => (await keyboard.boundingBox())!.y).toBeLessThan(before.y)
  await page.keyboard.press('Escape')
  await expect(keyboard).toBeHidden()
  await expect(toggle).toBeFocused()
})

test('edits a DX7 patch’s operator and algorithm, which a reload keeps', async ({ page }) => {
  await page.route('**/amy/9c739c7/amy.js', (route) =>
    route.fulfill({ contentType: 'text/javascript', body: STUB }),
  )
  await page.goto('/?emulator=0')
  await page.getByRole('link', { name: 'Patches' }).click()
  const open = page.getByRole('button', { name: 'DX7 BRASS 1: settings and tags' })
  await open.click()
  const panel = page.getByRole('region', { name: 'Settings of DX7 BRASS 1' })
  await page.getByRole('button', { name: 'Keyboard', exact: true }).click()
  const key = page.getByRole('button', { name: 'Key C4', exact: true })
  await key.focus()
  await page.keyboard.press('Space')
  await expect.poll(async () => (await patches(page)).length).toBe(1)

  const frequency = panel.getByRole('group', { name: 'Frequency and level' })
  const coarse = frequency.getByRole('slider', { name: 'Coarse' })
  await coarse.focus()
  await page.keyboard.press('ArrowUp')
  await expect(coarse).toHaveValue('1')
  await expect(frequency.getByText('1.00×')).toBeVisible()
  await key.focus()
  await page.keyboard.press('Space')
  await expect.poll(async () => (await patches(page)).length).toBe(2)

  const algorithm = panel.getByRole('radiogroup', { name: 'Algorithm' })
  await algorithm.getByRole('radio', { name: '22', exact: true }).focus()
  await page.keyboard.press('Home')
  await expect(algorithm.getByRole('radio', { name: '1', exact: true })).toBeChecked()
  await key.focus()
  await page.keyboard.press('Space')
  await expect.poll(async () => (await patches(page)).length).toBe(3)
  // Each change reached the engine as a different patch.
  expect(new Set(await patches(page)).size).toBe(3)

  await page.reload()
  await open.click()
  await expect(coarse).toHaveValue('1')
  await expect(algorithm.getByRole('radio', { name: '1', exact: true })).toBeChecked()

  await panel.getByRole('button', { name: 'Reset to factory' }).click()
  await page
    .getByRole('dialog', { name: 'Reset DX7 BRASS 1?' })
    .getByRole('button', { name: 'Reset to factory' })
    .click()
  await expect(coarse).toHaveValue('0')
  await expect(algorithm.getByRole('radio', { name: '22', exact: true })).toBeChecked()
  await expect(panel).toBeFocused()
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

test('switches the keyboard between the browser and a connected MD-7', async ({ page }) => {
  await page.goto('/?emulator=1')
  await page.getByRole('button', { name: 'Keyboard', exact: true }).click()
  const keyboard = page.getByRole('complementary', { name: 'Keyboard' })
  const browser = keyboard.getByRole('radio', { name: 'Browser' })
  const md7 = keyboard.getByRole('radio', { name: 'MD-7' })
  const note = keyboard.getByText(/^The MD-7 plays these keys only in Free Play/)
  await expect(browser).toBeChecked()
  await expect(note).toBeHidden()

  await browser.focus()
  await page.keyboard.press('ArrowRight')
  await expect(md7).toBeChecked()
  await expect(note).toBeVisible()
  // The computer keys play with focus on the switch.
  const key = keyboard.getByRole('button', { name: 'Key C4', exact: true })
  await page.keyboard.down('a')
  await expect(key).toHaveAttribute('data-held', 'true')
  await page.keyboard.up('a')
  await expect(key).not.toHaveAttribute('data-held')

  await page.keyboard.press('Home')
  await expect(browser).toBeChecked()
})
