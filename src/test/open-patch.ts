import { screen } from '@testing-library/react'
import type { UserEvent } from '@testing-library/user-event'

/** Picks a patch from the Synth screen's list, then opens its editor. */
export async function openDetails(user: UserEvent, name: string) {
  await user.click(await screen.findByRole('button', { name }))
  await user.click(screen.getByRole('button', { name: 'Edit sound' }))
}
