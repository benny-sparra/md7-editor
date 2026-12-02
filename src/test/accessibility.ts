import axe, { type ElementContext } from 'axe-core'
import { expect } from 'vitest'

/** Runs axe over the rendered DOM and fails with every violation it finds. */
export async function expectNoAxeViolations(context: ElementContext = document.body) {
  const result = await axe.run(context, {
    rules: {
      // jsdom has no layout engine: src/test/colour-contrast.test.ts checks colour instead.
      'color-contrast': { enabled: false },
    },
  })

  expect(
    result.violations.map(({ id, nodes }) => ({ id, targets: nodes.map((node) => node.target) })),
  ).toEqual([])
}
