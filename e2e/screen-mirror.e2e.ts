/**
 * The MD-7 Screen window, live, against the emulator's virtual MD-7, which switches mode when asked
 * (docs/plan/sysex-sync.md §7, E7).
 */
import { expect, test } from '@playwright/test'

test('shows the MD-7’s screen with help on it, and switches its mode', async ({ page }) => {
  await page.goto('/kit?emulator=1')
  await page.getByRole('button', { name: 'MD-7 Screen', exact: true }).click()
  const window = page.getByRole('complementary', { name: 'MD-7 Screen' })

  const picture = window.getByRole('img', { name: 'Your MD-7’s screen: Synthesizer, main page' })
  await expect(picture).toBeVisible()
  await expect(window.getByText('Live from your MD-7')).toBeVisible()
  // Drawn by the editor from what the MD-7 says it draws, so its text is real text.
  await expect(picture.getByText('FREE PLAY')).toBeVisible()

  // The arrows move along the modes; Enter switches the MD-7, and the window follows it.
  await window.getByRole('tab', { name: 'Synthesizer' }).focus()
  await page.keyboard.press('ArrowDown')
  await expect(picture).toBeVisible()
  await page.keyboard.press('Enter')
  await expect(window.getByRole('img', { name: /^Your MD-7’s screen: Looper/ })).toBeVisible()
  await expect(window.getByRole('tab', { name: 'Drum Looper' })).toHaveAttribute(
    'aria-selected',
    'true',
  )

  // Help is off at first; turned on, it is remembered.
  const help = window.getByRole('switch', { name: 'Show help' })
  await expect(help).not.toBeChecked()
  await expect(window.getByRole('toolbar', { name: 'Notes' })).toHaveCount(0)
  await help.focus()
  await page.keyboard.press('Space')
  await expect(window.getByRole('button', { name: '1. Voices' })).toBeVisible()
  await page.reload()
  await page.getByRole('button', { name: 'MD-7 Screen', exact: true }).click()
  await expect(window.getByRole('img', { name: /^Your MD-7’s screen/ })).toBeVisible()
  await expect(help).toBeChecked()
})

test('swaps the modes for a drop-down list in a narrow window', async ({ page }) => {
  await page.setViewportSize({ width: 614, height: 700 })
  await page.goto('/kit?emulator=1')
  await page.getByRole('button', { name: 'MD-7 Screen', exact: true }).click()
  const window = page.getByRole('complementary', { name: 'MD-7 Screen' })
  await expect(
    window.getByRole('img', { name: 'Your MD-7’s screen: Synthesizer, main page' }),
  ).toBeVisible()
  await expect(window.getByRole('tablist', { name: 'Modes' })).toBeHidden()

  // Choosing switches the MD-7, as the tabs do.
  const modes = window.getByRole('combobox', { name: 'Mode' })
  await modes.selectOption({ label: 'Drum Looper' })
  await expect(window.getByRole('img', { name: /^Your MD-7’s screen: Looper/ })).toBeVisible()

  await page.setViewportSize({ width: 1024, height: 700 })
  await expect(modes).toBeHidden()
  await expect(window.getByRole('tab', { name: 'Drum Looper' })).toHaveAttribute(
    'aria-selected',
    'true',
  )
})

test('plays with the Synthesizer page’s controls on the picture', async ({ page }) => {
  await page.goto('/kit?emulator=1')
  await page.getByRole('button', { name: 'MD-7 Screen', exact: true }).click()
  const window = page.getByRole('complementary', { name: 'MD-7 Screen' })
  const picture = window.getByRole('img', { name: 'Your MD-7’s screen: Synthesizer, main page' })

  // Dragging the dial changes the MD-7, which draws its page again.
  const filter = window.getByRole('slider', { name: 'Filter cutoff' })
  await expect(filter).toHaveValue('127')
  const box = (await filter.boundingBox())!
  const [x, y] = [box.x + box.width / 2, box.y + box.height / 2]
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move(x, y + 80, { steps: 4 })
  await page.mouse.up()
  await expect(filter).toHaveValue('64')
  await expect(filter).toBeFocused()

  await page.keyboard.press('Home')
  await expect(filter).toHaveValue('0')

  await window.getByRole('combobox', { name: 'Sound' }).selectOption('Juno A13 Trumpet')
  await expect(picture.getByText('Juno A13 Trumpet')).toBeVisible()
  await expect(picture.getByText('#2', { exact: true })).toBeVisible()

  // The last of the meter's five steps.
  const octave = window.getByRole('slider', { name: 'Octave' })
  const meter = (await octave.boundingBox())!
  await page.mouse.click(meter.x + meter.width * 0.9, meter.y + meter.height / 2)
  await expect(octave).toHaveValue('2')
})

test('changes the MIDI / USB and Settings pages on the picture', async ({ page }) => {
  await page.goto('/kit?emulator=1')
  await page.getByRole('button', { name: 'MD-7 Screen', exact: true }).click()
  const window = page.getByRole('complementary', { name: 'MD-7 Screen' })
  await window.getByRole('tab', { name: 'MIDI / USB' }).click()
  const midi = window.getByRole('img', { name: 'Your MD-7’s screen: MIDI / USB, MIDI page' })
  await window.getByRole('combobox', { name: 'MIDI channel' }).selectOption('10')
  await expect(midi.getByText('10', { exact: true })).toBeVisible()

  // Losing the MD-7 is asked about, and Escape keeps it and gives the focus back.
  const usb = window.getByRole('switch', { name: 'USB MIDI' })
  await usb.click()
  await expect(page.getByRole('dialog', { name: 'Turn USB MIDI off?' })).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(usb).toBeChecked()
  await expect(usb).toBeFocused()

  await window.getByRole('tab', { name: 'Settings' }).click()
  const settings = window.getByRole('img', { name: 'Your MD-7’s screen: Settings, settings' })
  await window.getByRole('switch', { name: 'Dual output' }).click()
  await expect(settings.getByText('ON', { exact: true })).toBeVisible()
  const led = window.getByRole('slider', { name: 'LED brightness' })
  await led.focus()
  await page.keyboard.press('End')
  await expect(settings.getByText('100%')).toBeVisible()
})

test('builds a beat on the Drum Looper’s picture', async ({ page }) => {
  await page.goto('/kit?emulator=1')
  await page.getByRole('button', { name: 'MD-7 Screen', exact: true }).click()
  const window = page.getByRole('complementary', { name: 'MD-7 Screen' })
  await window.getByRole('tab', { name: 'Drum Looper' }).click()
  const picture = window.getByRole('img', { name: /^Your MD-7’s screen: Looper/ })

  const hit = window.getByRole('button', { name: '2. Snare, step 2', exact: true })
  await expect(hit).toHaveAttribute('aria-pressed', 'false')
  await hit.click()
  await expect(hit).toHaveAttribute('aria-pressed', 'true')
  // Down two rows, and on from the keyboard.
  await page.keyboard.press('ArrowDown')
  await page.keyboard.press('ArrowDown')
  const below = window.getByRole('button', { name: '4. OHH, step 2', exact: true })
  await expect(below).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(below).toHaveAttribute('aria-pressed', 'true')

  await window.getByRole('button', { name: 'Play', exact: true }).click()
  await expect(picture.getByText('PLAY')).toBeVisible()
  await window.getByRole('slider', { name: 'Tempo' }).focus()
  await page.keyboard.press('Home')
  await expect(picture.getByText('60', { exact: true })).toBeVisible()

  const swing = window.getByRole('slider', { name: 'Swing' })
  await swing.focus()
  await page.keyboard.press('ArrowRight')
  await expect(swing).toHaveValue('51')
  await page.keyboard.press('End')
  await expect(swing).toHaveValue('75')

  await window.getByRole('radio', { name: '7. Clap' }).click()
  await window.getByRole('combobox', { name: 'Sound' }).selectOption('Cowbell')
  await expect(picture.getByText('Cowbell')).toBeVisible()
  await expect(window.getByRole('group', { name: '7. Cowbell' })).toBeVisible()
})
