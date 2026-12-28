/** Home's welcome plays the active set's pads: by pointer on the drawing, and from the keyboard. */
import { expect, test, type Page } from '@playwright/test'

declare global {
  interface Window {
    /** How many sounds the page has started. */
    soundsStarted: number
    /** The text drawn on canvases so far, each piece once. */
    drawnText: Set<string>
    /** How many lines each frame of the welcome's MD-7 had, oldest first. */
    linesDrawn: number[]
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

test.describe('the MD-7 coming together', () => {
  /** Notes how many lines each frame draws: a device with parts still to come has fewer. */
  async function countLines(page: Page) {
    await page.addInitScript(() => {
      window.linesDrawn = []
      let lines = 0
      const method = (name: 'clearRect' | 'stroke') =>
        Object.getOwnPropertyDescriptor(CanvasRenderingContext2D.prototype, name)!.value as (
          this: CanvasRenderingContext2D,
          ...args: unknown[]
        ) => void
      const clearRect = method('clearRect')
      const stroke = method('stroke')
      CanvasRenderingContext2D.prototype.clearRect = function (...args) {
        if (this.canvas.matches('[data-pads]')) {
          // Clearing starts a frame, so it ends the one before, if there was one.
          if (lines > 0) window.linesDrawn.push(lines)
          lines = 0
        }
        clearRect.apply(this, args)
      }
      CanvasRenderingContext2D.prototype.stroke = function (...args: unknown[]) {
        if (this.canvas.matches('[data-pads]')) lines++
        stroke.apply(this, args)
      }
    })
    return () => page.evaluate(() => window.linesDrawn)
  }
  const whole = async (lines: () => Promise<number[]>) => {
    // The same count for ten frames running: every part is there.
    await expect
      .poll(async () => {
        const last = (await lines()).slice(-10)
        return last.length === 10 && new Set(last).size === 1 && last[0]
      })
      .toBeGreaterThan(50)
    return (await lines()).at(-1)!
  }

  test('happens once, and again after a reload', async ({ page }) => {
    const lines = await countLines(page)
    await page.goto('/?emulator=0')
    const all = await whole(lines)
    expect((await lines())[0]).toBeLessThan(all / 2)

    await page.getByRole('link', { name: 'Pads', exact: true }).click()
    await expect(page.locator('canvas[data-pads]')).toHaveCount(0)
    await page.evaluate(() => {
      window.linesDrawn = []
    })
    await page.getByRole('link', { name: 'Home', exact: true }).click()
    await expect.poll(async () => (await lines()).length).toBeGreaterThan(10)
    expect(Math.min(...(await lines()))).toBe(all)

    await page.reload()
    await whole(lines)
    expect((await lines())[0]).toBeLessThan(all / 2)
  })

  test('finishes at once when a pad is played', async ({ page }) => {
    const lines = await countLines(page)
    await page.goto('/?emulator=0')
    const c4 = page.getByRole('button', { name: /^C4: / })
    await expect(c4).toBeAttached()
    await c4.focus()
    const before = (await lines()).length
    await page.keyboard.press('Enter')
    await expect.poll(async () => (await lines()).length).toBeGreaterThan(before + 3)
    const after = (await lines()).slice(before + 2)
    expect(Math.min(...after)).toBeGreaterThan(50)
  })

  test('is skipped with reduced motion', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' })
    const lines = await countLines(page)
    await page.goto('/?emulator=0')
    // Something to draw again for, so the first frame is counted.
    await page.getByRole('button', { name: /^C4: / }).focus()
    await expect.poll(async () => (await lines()).length).toBeGreaterThan(0)
    expect((await lines())[0]).toBeGreaterThan(50)
  })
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
