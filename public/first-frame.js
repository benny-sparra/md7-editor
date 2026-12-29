/*
 * Runs before the page is first drawn, to fit the first frame in its HTML (src/prerender.tsx) to
 * this browser. The frame is in English, so for a reader of another language it stays hidden until
 * the app draws in theirs. The language rule repeats resolveLocale in src/i18n/locale.ts, and
 * src/test/first-frame.test.ts holds them together. A file of its own because the security policy
 * allows no inline script.
 */
;(function () {
  var root = document.documentElement
  var stored = null
  try {
    stored = localStorage.getItem('md7-editor.language')
  } catch {
    // Storage is blocked: go by the browser's languages.
  }
  var supported = /^(en|fr|es|de|pt|uk|zh)(-|$)/i
  var chosen = /^(en-GB|en-US|fr|es|de|pt-BR|uk|zh-Hans)$/i.test(stored || '')
    ? stored
    : (navigator.languages || []).find(function (language) {
        return supported.test(language)
      }) || 'en'
  if (!/^en(-|$)/i.test(chosen)) root.setAttribute('data-first-frame', 'hidden')
  if ('showDirectoryPicker' in window) root.setAttribute('data-card-picker', '')
})()
