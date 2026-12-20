import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'

import { expectNoAxeViolations } from '@/test/accessibility'
import { AppNav } from './app-nav'
import { ScreenLoading } from './screen-loading'

afterEach(() => {
  cleanup()
  window.history.replaceState(null, '', '/')
})

describe('ScreenLoading', () => {
  it.each([
    ['home', 'Home'],
    ['samples', 'Samples'],
    ['kit', 'Pads'],
    ['patches', 'Synth'],
  ] as const)('announces itself and draws the nav knob of the %s screen', (route, name) => {
    window.history.replaceState(null, '', route === 'home' ? '/' : `/${route}`)
    render(
      <>
        <AppNav
          route={route}
          soundOpen={false}
          onToggleSound={() => {}}
          soundButtonRef={null}
          learnOpen={false}
          onToggleLearn={() => {}}
        />
        <ScreenLoading />
      </>,
    )
    const status = screen.getByRole('status')
    expect(status.textContent).toBe('Loading…')
    const knob = status.querySelector('svg')
    expect(knob?.getAttribute('aria-hidden')).toBe('true')
    expect(knob?.innerHTML).toBe(screen.getByRole('link', { name }).querySelector('svg')?.innerHTML)
  })

  it('has no axe violations', async () => {
    render(
      <main>
        <h1>MD-7 Editor</h1>
        <ScreenLoading />
      </main>,
    )
    await expectNoAxeViolations()
  })
})
