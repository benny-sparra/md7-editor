import { screen } from '@testing-library/react'
import type { UserEvent } from '@testing-library/user-event'

/** Chooses a slot from the Samples screen's list, then folds out its editor if it isn't already. */
export async function openSlot(user: UserEvent, slot: number) {
  await user.click(
    await screen.findByRole('radio', { name: new RegExp(`, slot ${slot}$`) }, { timeout: 10_000 }),
  )
  const edit = screen
    .getAllByRole('button', { name: /^Edit / })
    .find((button) => button.hasAttribute('aria-expanded'))
  if (!edit) throw new Error(`No editor to open for slot ${slot}`)
  if (edit.getAttribute('aria-expanded') === 'false') await user.click(edit)
}
