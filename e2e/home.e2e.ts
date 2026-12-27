/** Home's welcome plays the active set's pads: by pointer on the drawing, and from the keyboard. */
import { expect, test } from '@playwright/test'

declare global {
  interface Window {
    /** How many sounds the page has started. */
    soundsStarted: number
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
  await expect(welcome.getByText(/^Play the pads: click them/)).toBeVisible()
  const sounds = () => page.evaluate(() => window.soundsStarted)
  expect(await sounds()).toBe(0)

  // C4, the nearest pad on the left.
  const drawing = welcome.locator('canvas[data-pads]')
  const box = (await drawing.boundingBox())!
  await drawing.click({ position: { x: box.width * 0.506, y: box.height * 0.822 } })
  await expect.poll(sounds).toBe(1)

  await page.keyboard.press('s')
  await expect.poll(sounds).toBe(2)

  await welcome.getByRole('button', { name: /^C4: / }).focus()
  await page.keyboard.press('ArrowRight')
  await expect(welcome.getByRole('button', { name: /^C♯4: / })).toBeFocused()
  await page.keyboard.press('Enter')
  await expect.poll(sounds).toBe(3)
})
