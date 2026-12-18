import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'

import { demoTree } from '@/lib/screen/demo'
import { ScreenView } from './screen-view'

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

it.each([
  ['squeezes text a little too wide for its box', 1.1, /^scaleX\(0\.9/],
  ['leaves text that fits', 0.9, /^$/],
  ['leaves text the MD-7 cuts off too', 2, /^$/],
])('%s', (_, ratio, transform) => {
  const label = demoTree().nodes.find((node) => node.text === 'FREE PLAY')!
  const width = label.x2 - label.x1 + 1
  vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(width * ratio)
  render(<ScreenView tree={{ nodes: [{ ...label, index: 0, parent: -1 }] }} label="Screen" />)
  expect(screen.getByText('FREE PLAY').style.transform).toMatch(transform)
})
