import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { LANGUAGE_STORAGE_KEY, resolveLocale } from '@/i18n/locale'
import script from '../../public/first-frame.js?raw'

// The script runs before the app has loaded, so it can't share the app's code: these hold it to it.
function run(source = script) {
  const element = document.createElement('script')
  element.textContent = source
  document.head.append(element)
  element.remove()
}

const root = document.documentElement

beforeEach(() => {
  localStorage.clear()
})

afterEach(() => {
  vi.restoreAllMocks()
  root.removeAttribute('data-first-frame')
  root.removeAttribute('data-card-picker')
})

describe('public/first-frame.js', () => {
  it.each<[string | null, string[]]>([
    [null, []],
    [null, ['en-GB']],
    [null, ['en-US', 'fr']],
    [null, ['en-PH']],
    [null, ['fr-CA', 'en']],
    [null, ['pt-PT']],
    [null, ['zh-TW']],
    [null, ['uk']],
    [null, ['ja', 'de-AT', 'en']],
    [null, ['ja', 'en', 'de']],
    [null, ['ja']],
    ['de', ['en-GB']],
    ['en-GB', ['fr']],
    ['zh-Hans', ['en']],
    ['nonsense', ['fr']],
    ['nonsense', ['en']],
  ])(
    'hides the English frame just when the app won’t be in English: %s, %j',
    (stored, languages) => {
      if (stored) localStorage.setItem(LANGUAGE_STORAGE_KEY, stored)
      vi.spyOn(navigator, 'languages', 'get').mockReturnValue(languages)
      run()
      const english = resolveLocale(stored, languages).startsWith('en-')
      expect(root.getAttribute('data-first-frame')).toBe(english ? null : 'hidden')
    },
  )

  it('hides the notice about cards just where the browser can open one', () => {
    run()
    expect(root.hasAttribute('data-card-picker')).toBe(false)
    // Set by a script, as the page's own window isn't the global object tests see.
    run('window.showDirectoryPicker = function () {}')
    run()
    run('delete window.showDirectoryPicker')
    expect(root.hasAttribute('data-card-picker')).toBe(true)
  })
})
