/**
 * Renders hooks that edit a Set: `useSets` and `useSet` over a fake device whose Set store holds a
 * Set made from a card fixture, as importing that card would.
 */
import { renderHook, waitFor } from '@testing-library/react'
import { expect } from 'vitest'

import { parseLoadInfo } from '@/lib/card/parse'
import { MANIFEST_PATH } from '@/lib/card/types'
import type { SetRecord } from '@/lib/sets/types'
import { readWavInfo } from '@/lib/wav/read'
import type { CardFixture } from '@/test/fixtures/cards'
import { emptySet } from '@/test/fixtures/sets'
import { withDevice, type FakeDevice } from './fake-device'
import { useSet, type SetController } from '../use-set'
import { ACTIVE_SET_KEY, useSets, type SetsController } from '../use-sets'

const bytesOf = (data: Uint8Array | string) =>
  typeof data === 'string' ? new TextEncoder().encode(data) : data

/**
 * Saves a Set holding `fixture`'s manifest, with every readable WAV on the card in the device's
 * Library and bound in the Set, so a test can assign a file the manifest doesn't use yet.
 */
export async function setFromCard(
  device: FakeDevice,
  fixture: CardFixture,
  overrides: Partial<SetRecord> = {},
): Promise<SetRecord> {
  const files: Record<string, string> = {}
  let manifest = ''
  for (const [path, data] of fixture.files) {
    const bytes = bytesOf(data)
    if (path === MANIFEST_PATH) manifest = new TextDecoder().decode(bytes)
    if (!/\.wav$/i.test(path)) continue
    const read = readWavInfo(bytes)
    if (read.status !== 'ok') continue
    const sample = await device.library.add({
      name: path
        .split('/')
        .pop()!
        .replace(/\.wav$/i, ''),
      fileName: path.split('/').pop()!,
      original: bytes,
      originalInfo: read.info,
      md7: bytes,
      md7Info: read.info,
    })
    files[path.toLowerCase()] = sample.id
  }
  const set: SetRecord = {
    ...emptySet({ id: `set-${fixture.name}`, name: fixture.name }),
    ...(manifest && { info: parseLoadInfo(manifest).info }),
    files,
    ...overrides,
  }
  await device.sets.put(set)
  return set
}

/** Forgets the active Set a previous test remembered. */
export function forgetActiveSet() {
  try {
    localStorage.removeItem(ACTIVE_SET_KEY)
  } catch {
    // jsdom always has storage; nothing to forget otherwise.
  }
}

/**
 * Renders `useSets`, `useSet` and `use`, and waits until the active Set's samples are read. Saves
 * wait `saveDelayMs` (long by default, so tests flush by hand).
 */
export async function renderWithSet<T>(
  device: FakeDevice,
  use: (set: SetController, sets: SetsController) => T,
  options: { saveDelayMs?: number; ready?: boolean } = {},
) {
  forgetActiveSet()
  const { saveDelayMs = 60_000, ready = true } = options
  const hook = renderHook(
    () => {
      const sets = useSets()
      const set = useSet(sets, { saveDelayMs })
      return { sets, set, ...use(set, sets) }
    },
    { wrapper: withDevice(device) },
  )
  if (ready) await waitFor(() => expect(hook.result.current.set.state.status).toBe('ready'))
  return hook
}
