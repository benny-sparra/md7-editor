import { createInstance } from 'i18next'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { createLocaleSwitcher } from './index'
import { LANGUAGE_STORAGE_KEY } from './locale'

type Loaded = { default: Record<string, unknown> }

function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (reason: Error) => void
  const promise = new Promise<T>((onResolve, onReject) => {
    resolve = onResolve
    reject = onReject
  })
  return { promise, resolve, reject }
}

/** Strings with just the word for Close. */
const closeAs = (close: string): Loaded => ({ default: { common: { close } } })

/** An i18n instance in English, with importers the test settles by hand. */
async function makeSwitcher() {
  const instance = createInstance()
  await instance.init({
    lng: 'en-GB',
    fallbackLng: 'en-GB',
    resources: { 'en-GB': { translation: { common: { close: 'Close', dismiss: 'Dismiss' } } } },
  })
  const fr = deferred<Loaded>()
  const importFr = vi.fn(() => fr.promise)
  const strings = (close: string) => () => Promise.resolve(closeAs(close))
  const switcher = createLocaleSwitcher(instance, {
    'en-US': strings('Close it'),
    fr: importFr,
    es: strings('Cerrar'),
    de: strings('Schließen'),
    'pt-BR': strings('Fechar'),
    uk: strings('Закрити'),
    'zh-Hans': strings('关闭'),
  })
  return { instance, switcher, fr, importFr }
}

afterEach(() => localStorage.removeItem(LANGUAGE_STORAGE_KEY))

describe('switching language', () => {
  it('keeps the current language until the new strings arrive, then remembers the choice', async () => {
    const { instance, switcher, fr } = await makeSwitcher()

    const changing = switcher.change('fr')
    expect(instance.language).toBe('en-GB')
    expect(localStorage.getItem(LANGUAGE_STORAGE_KEY)).toBeNull()

    fr.resolve(closeAs('Fermer'))
    expect(await changing).toBe(true)
    expect(instance.t('common.close')).toBe('Fermer')
    expect(instance.t('common.dismiss')).toBe('Dismiss')
    expect(localStorage.getItem(LANGUAGE_STORAGE_KEY)).toBe('fr')
  })

  it('stays in the current language, and keeps no choice, when the strings can’t be loaded', async () => {
    const { instance, switcher, fr, importFr } = await makeSwitcher()

    fr.reject(new Error('offline'))
    expect(await switcher.change('fr')).toBe(false)
    expect(instance.t('common.close')).toBe('Close')
    expect(localStorage.getItem(LANGUAGE_STORAGE_KEY)).toBeNull()

    // Choosing it again tries again.
    importFr.mockResolvedValueOnce(closeAs('Fermer'))
    expect(await switcher.change('fr')).toBe(true)
    expect(instance.t('common.close')).toBe('Fermer')
  })

  it('shows the last language chosen when an earlier one loads later', async () => {
    const { instance, switcher, fr } = await makeSwitcher()

    const slow = switcher.change('fr')
    expect(await switcher.change('de')).toBe(true)
    fr.resolve(closeAs('Fermer'))

    expect(await slow).toBe(false)
    expect(instance.t('common.close')).toBe('Schließen')
    expect(localStorage.getItem(LANGUAGE_STORAGE_KEY)).toBe('de')
  })

  it('loads each language once', async () => {
    const { switcher, fr, importFr } = await makeSwitcher()
    fr.resolve(closeAs('Fermer'))

    await switcher.change('fr')
    await switcher.change('en-GB')
    await switcher.change('fr')

    expect(importFr).toHaveBeenCalledOnce()
  })

  it('doesn’t remember a language that was only detected', async () => {
    const { instance, switcher } = await makeSwitcher()

    expect(await switcher.show('de')).toBe(true)
    expect(instance.t('common.close')).toBe('Schließen')
    expect(localStorage.getItem(LANGUAGE_STORAGE_KEY)).toBeNull()
  })
})
