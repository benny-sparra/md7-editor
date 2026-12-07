import { cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { TagField } from './tag-field'

afterEach(cleanup)

const tags = [
  { tag: '808', count: 2 },
  { tag: 'kick', count: 3 },
  { tag: 'kicks', count: 1 },
  { tag: 'snare', count: 1 },
]

function renderField(own: string[] = ['kicks']) {
  const onTag = vi.fn(async () => 1)
  render(<TagField sample={{ tags: own }} tags={tags} onTag={onTag} />)
  const field = screen.getByRole<HTMLInputElement>('combobox', { name: 'New tag' })
  return { onTag, field, user: userEvent.setup() }
}

const options = () =>
  within(screen.getByRole('listbox', { name: 'Tags in the Library' }))
    .getAllByRole('option')
    .map((option) => option.textContent)

describe('TagField', () => {
  it('lists the Library’s tags the sample lacks as you type, and adds the typed text on Enter', async () => {
    const { onTag, field, user } = renderField()
    expect(field.placeholder).toBe('Add a tag…')
    expect(field.getAttribute('aria-expanded')).toBe('false')
    await user.type(field, 'K')
    expect(field.getAttribute('aria-expanded')).toBe('true')
    // kicks is on the sample already; each option shows how many samples carry it.
    expect(options()).toEqual(['kick3'])
    await user.type(field, 'x')
    expect(screen.queryByRole('listbox')).toBeNull()
    await user.keyboard('{Backspace}{Backspace}dusty {Enter}')
    expect(onTag).toHaveBeenCalledWith('dusty', true)
    expect(field.value).toBe('')
    expect(await screen.findByRole('status')).toHaveProperty(
      'textContent',
      'Tagged 1 sample dusty.',
    )
  })

  it('moves through the menu with the arrow keys and adds the highlighted tag on Enter', async () => {
    const { onTag, field, user } = renderField([])
    await user.type(field, 'a')
    expect(options()).toEqual(['kick3', 'kicks1', 'snare1'].filter((name) => name.includes('a')))
    await user.keyboard('{ArrowDown}')
    const [first] = screen.getAllByRole('option')
    expect(field.getAttribute('aria-activedescendant')).toBe(first!.id)
    expect(first!.getAttribute('aria-selected')).toBe('true')
    await user.keyboard('{ArrowUp}{ArrowDown}{Enter}')
    expect(onTag).toHaveBeenCalledWith('snare', true)
    expect(document.activeElement).toBe(field)
  })

  it('closes the menu on Escape, and adds a tag on a click', async () => {
    const { onTag, field, user } = renderField([])
    await user.type(field, 'ki')
    await user.keyboard('{Escape}')
    expect(field.getAttribute('aria-expanded')).toBe('false')
    await user.keyboard('{ArrowDown}')
    expect(field.getAttribute('aria-expanded')).toBe('true')
    await user.click(screen.getByRole('option', { name: /^kicks/ }))
    expect(onTag).toHaveBeenCalledWith('kicks', true)
    expect(document.activeElement).toBe(field)
  })
})
