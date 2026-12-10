/**
 * The Sound, Effects and Settings screens wait on MD-7 firmware and say so (docs/v1-spec.md §9).
 * The header doesn't link to them yet (docs/plan/gated-tabs.md), so they open by address.
 */
import { expect, test } from '@playwright/test'

const SCREENS = [
  {
    name: 'Sound',
    path: '/sound',
    body: /^The Free Play sound controls need firmware/,
    control: 'Pitch bend',
  },
  { name: 'Effects', path: '/effects', body: /^The effects need the sound engine to support them/ },
  { name: 'Settings', path: '/settings', body: /^Device settings need firmware/ },
]

for (const screen of SCREENS) {
  test(`opens ${screen.name} and says why it waits for firmware`, async ({ page }) => {
    await page.goto(screen.path)
    const nav = page.getByRole('navigation', { name: 'Screens' })
    await expect(nav.getByRole('link', { name: 'Patches' })).toBeVisible()
    await expect(nav.getByRole('link', { name: screen.name, exact: true })).toHaveCount(0)

    const main = page.getByRole('main')
    await expect(main.getByRole('heading', { level: 2, name: screen.name })).toBeVisible()
    const note = main.getByRole('note')
    await expect(note.getByText('Needs firmware update')).toBeVisible()
    await expect(note.getByText(screen.body)).toBeVisible()
    await expect(
      note.getByRole('link', {
        name: 'Follow the firmware request on GitHub (opens in a new tab)',
      }),
    ).toHaveAttribute('href', /github\.com\/.+\/issues\/1$/)

    // Every control is disabled, and says why and what it waits for.
    const controls = main.locator('input, select, [role="slider"]')
    await expect(controls.first()).toBeVisible()
    for (const control of await controls.all()) await expect(control).toBeDisabled()
    await expect(controls.first()).toHaveAccessibleDescription(/^Needs firmware update.+ Needs: /)
  })
}
