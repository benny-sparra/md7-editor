/**
 * Pins the browser's language for tests to British English so a test reads the same text on every
 * machine, and loads the resources before any test renders.
 */
import { i18nReady } from '@/i18n'

if (typeof navigator !== 'undefined') {
  Object.defineProperty(navigator, 'languages', { configurable: true, value: ['en-GB'] })
}

await i18nReady
