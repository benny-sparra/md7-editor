import { cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { TagPicker } from './tags-popover'

const tags = [
  { tag: 'Kits', count: 3 },
  { tag: '808', count: 2 },
  { tag: 'loops', count: 1 },
]

function renderPicker(targets = [{ tags: ['Kits'] }, { tags: [] }], known = tags) {
  const onTag = vi.fn(async () => targets.length)
  render(<TagPicker targets={targets} tags={known} onTag={onTag} />)
  return onTag
}

describe('TagPicker', () => {
  afterEach(cleanup)

  it('filters the tags as you type and offers to add one that isn’t there', async () => {
    const onTag = renderPicker()
    const user = userEvent.setup()
    const field = screen.getByRole('textbox', { name: 'New tag' })
    expect(field.getAttribute('aria-describedby')).toBeTruthy()
    const names = () =>
      screen.queryAllByRole('checkbox').map((box) => box.parentElement?.textContent)
    expect(names()).toEqual(['808', 'Kits', 'loops'])

    await user.type(field, 'KI')
    expect(names()).toEqual(['Kits'])
    expect(screen.getByRole('button', { name: 'Add tag “KI”' })).toBeTruthy()
    await user.type(field, 'cks')
    expect(names()).toEqual([])
    await user.click(screen.getByRole('button', { name: 'Add tag “KIcks”' }))
    expect(onTag).toHaveBeenCalledWith('KIcks', true)
    expect((field as HTMLInputElement).value).toBe('')
    expect(screen.getByRole('status').textContent).toBe('Tagged 2 samples KIcks.')
  })

  it('ticks the Library’s spelling when Enter names a tag it has', async () => {
    const onTag = renderPicker()
    const user = userEvent.setup()
    await user.type(screen.getByRole('textbox', { name: 'New tag' }), ' kits {Enter}')
    expect(onTag).toHaveBeenCalledWith('Kits', true)
    expect(screen.queryByRole('button', { name: /^Add tag/ })).toBeNull()
  })

  it('moves from the field to the tick boxes, one tab stop moved with the arrow keys', async () => {
    const onTag = renderPicker()
    const user = userEvent.setup()
    screen.getByRole('textbox', { name: 'New tag' }).focus()
    await user.keyboard('{ArrowDown}')
    const group = screen.getByRole('group', { name: 'Tags' })
    const boxes = within(group).getAllByRole<HTMLInputElement>('checkbox')
    expect(document.activeElement).toBe(boxes[0])
    expect(boxes.map((box) => box.tabIndex)).toEqual([0, -1, -1])
    await user.keyboard('{End}')
    expect(document.activeElement).toBe(boxes[2])
    await user.keyboard('{ArrowUp}')
    expect(document.activeElement).toBe(boxes[1])
    // Kits is on one of two targets: mixed, and a tick puts it on both.
    expect(boxes[1]!.indeterminate).toBe(true)
    await user.keyboard(' ')
    expect(onTag).toHaveBeenCalledWith('Kits', true)
  })

  it('says how to start when the Library has no tags', () => {
    renderPicker([{ tags: [] }], [])
    expect(screen.queryByRole('group')).toBeNull()
    screen.getByText('No tags yet. Type one above and press Enter to add it.')
  })
})
