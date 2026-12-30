import { cleanup, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'

afterEach(cleanup)

const messageOf = (error: unknown) => (error as Error).message

describe('queries that find nothing', () => {
  it('print the page when they fail a test, at once or after waiting', async () => {
    render(<p>On the page</p>)
    const wait = screen.findByRole('button', { name: 'Missing' }, { timeout: 60 })
    expect(messageOf(await wait.catch((error: unknown) => error))).toContain('On the page')
    expect(() => screen.getByRole('button', { name: 'Missing' })).toThrow('On the page')
  })

  it('don’t print it for a look that will be repeated', async () => {
    render(<p>On the page</p>)
    const looks: string[] = []
    await waitFor(() => {
      try {
        screen.getByText('Missing')
      } catch (error) {
        looks.push(messageOf(error))
        if (looks.length < 2) throw error
      }
    })
    expect(looks[0]).toContain('Missing')
    expect(looks.join()).not.toContain('On the page')
  })
})
