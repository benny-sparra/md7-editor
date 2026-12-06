import { cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { LibrarySidebar } from './library-sidebar'

afterEach(cleanup)

const group = { id: 'g', name: 'Group', sourceUrl: 'https://example.org/', licence: 'MIT' } as const
const bank = (id: string) => ({ id, group: 'g', name: `Bank ${id}`, file: `g/${id}.syx` })

describe('LibrarySidebar', () => {
  it('never lists a bank with no voices', async () => {
    render(
      <LibrarySidebar
        groups={[group]}
        banks={[bank('a'), bank('empty'), bank('b')]}
        sizes={
          new Map([
            ['g', 3],
            ['a', 1],
            ['b', 2],
          ])
        }
        counts={
          new Map([
            ['g', 3],
            ['a', 1],
            ['b', 2],
          ])
        }
        matched={3}
        value={{ kind: 'all' }}
        onChoose={vi.fn()}
      />,
    )
    await userEvent.setup().click(screen.getByTitle('Show Group banks'))
    const tree = screen.getByRole('tree', { name: 'Collections and banks' })
    expect(
      within(tree)
        .getAllByRole('treeitem')
        .map((row) => row.textContent),
    ).toEqual(['All3', 'Group3', 'Bank a1', 'Bank b2'])
    expect(screen.getByRole('treeitem', { name: /^Bank b/ }).getAttribute('aria-setsize')).toBe('2')
  })

  it('opens the collection of a bank chosen from elsewhere', () => {
    const props = {
      groups: [group],
      banks: [bank('a')],
      sizes: new Map([
        ['g', 1],
        ['a', 1],
      ]),
      counts: new Map([
        ['g', 1],
        ['a', 1],
      ]),
      matched: 1,
      onChoose: vi.fn(),
    }
    const { rerender } = render(<LibrarySidebar {...props} value={{ kind: 'all' }} />)
    expect(screen.queryByRole('treeitem', { name: /^Bank a/ })).toBeNull()
    rerender(<LibrarySidebar {...props} value={{ kind: 'bank', id: 'a', group: 'g' }} />)
    expect(screen.getByRole('treeitem', { name: /^Group/ }).getAttribute('aria-expanded')).toBe(
      'true',
    )
    expect(screen.getByRole('treeitem', { name: /^Bank a/ }).getAttribute('aria-selected')).toBe(
      'true',
    )
  })
})
