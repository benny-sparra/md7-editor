import { vi } from 'vitest'

import { browserInputs } from '../browser-inputs'
import { FakeInputs } from './fake-inputs'

/** Puts fake inputs in place of the browser's until `vi.restoreAllMocks()`, for rendered tests. */
export function fakeBrowserInputs(): FakeInputs {
  const inputs = new FakeInputs()
  vi.spyOn(browserInputs, 'permission').mockImplementation(inputs.permission)
  vi.spyOn(browserInputs, 'open').mockImplementation(inputs.open)
  vi.spyOn(browserInputs, 'list').mockImplementation(inputs.list)
  vi.spyOn(browserInputs, 'watch').mockImplementation(inputs.watch)
  return inputs
}
