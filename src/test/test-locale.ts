/**
 * Pins the browser's language for tests to British English so a test reads the same text on every
 * machine, and loads the resources before any test renders. The i18n module picks its language
 * when it loads, so it is imported only after the pin (a static import would run first).
 */
if (typeof navigator !== 'undefined') {
  Object.defineProperty(navigator, 'languages', { configurable: true, value: ['en-GB'] })
}

const { i18nReady } = await import('@/i18n')
await i18nReady
