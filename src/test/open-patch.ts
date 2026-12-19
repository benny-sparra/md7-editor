import { screen } from '@testing-library/react'
import type { UserEvent } from '@testing-library/user-event'

/** Picks a patch from the Synth screen's list, then folds out its editor if it isn't already. */
export async function openDetails(user: UserEvent, name: string) {
  await user.click(await screen.findByRole('button', { name }))
  const edit = screen.getByRole('button', { name: /^Edit (sound|tags)$/ })
  if (edit.getAttribute('aria-expanded') === 'false') await user.click(edit)
}
