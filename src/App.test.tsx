import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'

import App from './App.tsx'

describe('App', () => {
  it('renders the editor heading', () => {
    render(<App />)
    expect(screen.getByRole('heading', { level: 1, name: 'MD-7 Editor' })).toBeTruthy()
  })
})
