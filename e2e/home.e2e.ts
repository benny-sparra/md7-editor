/** Home's welcome plays the active set's pads: by pointer on the drawing, and from the keyboard. */
import { expect, test, type Page } from '@playwright/test'

declare global {
  interface Window {
    /** How many sounds the page has started. */
    soundsStarted: number
    /** The text drawn on canvases so far, each piece once. */
    drawnText: Set<string>
  }
}

test('plays the first set’s pads from the welcome', async ({ page }) => {
  // Still, so the drawing's pads stay where this clicks.
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.addInitScript(() => {
    window.soundsStarted = 0
    const { value: start } = Object.getOwnPropertyDescriptor(
      AudioBufferSourceNode.prototype,
      'start',
    ) as { value: (this: AudioBufferSourceNode, ...args: (number | undefined)[]) => void }
    AudioBufferSourceNode.prototype.start = function (...args) {
      window.soundsStarted++
      start.apply(this, args)
    }
  })
  await page.goto('/?emulator=0')
  await expect(page.getByRole('radio', { name: 'My first set' })).toBeChecked()
  const welcome = page.getByRole('region', { name: 'Welcome to the MD-7 Editor' })
  await expect(welcome).toBeVisible()
  const sounds = () => page.evaluate(() => window.soundsStarted)
  expect(await sounds()).toBe(0)

  // C4, the nearest pad on the left.
  const drawing = welcome.locator('canvas[data-pads]')
  const box = (await drawing.boundingBox())!
  await drawing.click({ position: { x: box.width * 0.23, y: box.height * 0.766 } })
  await expect.poll(sounds).toBe(1)

  await page.keyboard.press('s')
  await expect.poll(sounds).toBe(2)

  await welcome.getByRole('button', { name: /^C4: / }).focus()
  await page.keyboard.press('ArrowRight')
  await expect(welcome.getByRole('button', { name: /^C♯4: / })).toBeFocused()
  await page.keyboard.press('Enter')
  await expect.poll(sounds).toBe(3)
})

test('turns the welcome’s MD-7 by dragging it', async ({ page }) => {
  // Still, so only the drag changes the drawing, and it stays where it's left.
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto('/?emulator=0')
  await expect(page.getByRole('radio', { name: 'My first set' })).toBeChecked()
  const drawing = page.locator('canvas[data-pads]')
  await drawing.scrollIntoViewIfNeeded()
  const pixels = () => drawing.evaluate((canvas: HTMLCanvasElement) => canvas.toDataURL())
  const box = (await drawing.boundingBox())!
  // The left platter, away from the pads.
  const [x, y] = [box.x + box.width * 0.32, box.y + box.height * 0.38]
  await page.mouse.move(x, y)
  await expect(drawing).toHaveCSS('cursor', 'grab')
  const before = await pixels()

  await page.mouse.down()
  await page.mouse.move(x + 90, y, { steps: 5 })
  await expect(drawing).toHaveCSS('cursor', 'grabbing')
  await expect.poll(pixels).not.toBe(before)
  await page.mouse.up()
  await expect(drawing).toHaveCSS('cursor', 'grab')
})

test.describe('the letters of the computer keys', () => {
  test.use({ hasTouch: true })

  /** Opens Home, still, noting what's written on the drawing. */
  async function openHome(page: Page) {
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await page.addInitScript(() => {
      window.drawnText = new Set()
      const { value: fillText } = Object.getOwnPropertyDescriptor(
        CanvasRenderingContext2D.prototype,
        'fillText',
      ) as { value: CanvasRenderingContext2D['fillText'] }
      CanvasRenderingContext2D.prototype.fillText = function (text, ...args) {
        if (this.canvas.matches('[data-pads]')) window.drawnText.add(text)
        fillText.call(this, text, ...args)
      }
    })
    await page.goto('/?emulator=0')
    await expect(page.getByRole('radio', { name: 'My first set' })).toBeChecked()
    const drawing = page.locator('canvas[data-pads]')
    await drawing.scrollIntoViewIfNeeded()
    const box = (await drawing.boundingBox())!
    return {
      c4: [box.x + box.width * 0.23, box.y + box.height * 0.766] as const,
      letters: () => page.evaluate(() => [...window.drawnText].sort().join('')),
    }
  }

  test('come up on the pads with samples after the first click, not a tap', async ({ page }) => {
    const { c4, letters } = await openHome(page)
    const pixels = () =>
      page.locator('canvas[data-pads]').evaluate((canvas: HTMLCanvasElement) => canvas.toDataURL())
    const before = await pixels()
    await page.touchscreen.tap(...c4)
    // The tap lights the pad, so it was a press.
    await expect.poll(pixels).not.toBe(before)
    expect(await letters()).toBe('')

    await page.mouse.click(...c4)
    await expect.poll(letters).toBe('ADEFGSTWY')
  })

  test('come up after the first key typed', async ({ page }) => {
    const { letters } = await openHome(page)
    await page.keyboard.press('d')
    await expect.poll(letters).toBe('ADEFGSTWY')
  })
})
