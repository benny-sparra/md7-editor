import { render } from '@testing-library/react'
import { describe, expect, it } from 'vitest'

import { Grille } from './grille'

describe('Grille', () => {
  it('is decoration, hidden from assistive technology', () => {
    const { container } = render(<Grille slots={4} />)
    expect(container.firstElementChild?.getAttribute('aria-hidden')).toBe('true')
    expect(container.firstElementChild?.children).toHaveLength(4)
  })

  it('lights slots from the left as a meter', () => {
    const { container } = render(<Grille slots={5} lit={2} />)
    const lit = [...(container.firstElementChild?.children ?? [])].map((slot) =>
      slot.classList.contains('bg-accent'),
    )
    expect(lit).toEqual([true, true, false, false, false])
  })
})
