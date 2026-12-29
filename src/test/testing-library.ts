/**
 * Makes waiting cheap. While `waitFor` and `findBy…` wait, every look that finds nothing builds an
 * error, and Testing Library prints the whole page into it, only to throw it away at the next look.
 * With the app rendered that took more of the CPU than the work being waited for, so waits ran out
 * when the computer was busy. Nothing is lost: when a wait does run out, the page is printed then,
 * and a plain `getBy…` still prints it.
 */
import { configure, getConfig } from '@testing-library/react'

const { getElementError } = getConfig()

configure({
  getElementError(message, container) {
    // On while Testing Library is only looking. Not in its types.
    const looking = '_disableExpensiveErrorDiagnostics'
    if (!Reflect.get(getConfig(), looking)) return getElementError(message, container)
    const error = new Error(message ?? '')
    error.name = 'TestingLibraryElementError'
    return error
  },
})
