/**
 * How Library samples sound (docs/plan/tagging.md §5.1), measured from their MD-7 copies when
 * first needed. A sample's id is the hash of its audio, so what's measured never goes stale and is
 * kept for the session. Only one-shots are measured; loops get none.
 */
import { useEffect, useState } from 'react'

import { useDevice } from '@/lib/device/device-provider'
import { decodePcm16 } from '@/lib/wav/edit'
import { soundFeatures, type SoundFeatures } from '@/lib/wav/features'
import { readWavInfo } from '@/lib/wav/read'
import { bySound } from '@/lib/wav/sound-match'
import { isOneShot } from '@/lib/workspace/facets'
import type { LibrarySample, SampleLibrary } from '@/lib/workspace/types'

/** By sample id; null for a sample that can't be measured (silent, or unreadable). */
const measured = new Map<string, Promise<SoundFeatures | null>>()

function measure(library: SampleLibrary, id: string): Promise<SoundFeatures | null> {
  let features = measured.get(id)
  if (!features) {
    features = library.readMd7(id).then(
      (bytes) => {
        const header = readWavInfo(bytes, bytes.length)
        if (header.status !== 'ok') return null
        const channels = decodePcm16(bytes, header.info)
        return channels ? soundFeatures(channels, header.info.sampleRate) : null
      },
      () => {
        // A failed read is tried again next time.
        measured.delete(id)
        return null
      },
    )
    measured.set(id, features)
  }
  return features
}

/** The features of each one-shot in `samples` that can be measured, by id. */
export async function loadSoundFeatures(
  library: SampleLibrary,
  samples: readonly Pick<LibrarySample, 'id' | 'md7' | 'music'>[],
): Promise<Map<string, SoundFeatures>> {
  const found = new Map<string, SoundFeatures>()
  await Promise.all(
    samples.filter(isOneShot).map(async ({ id }) => {
      const features = await measure(library, id)
      if (features) found.set(id, features)
    }),
  )
  return found
}

/**
 * `ids` from the closest-sounding to `anchor`'s features to the furthest (the anchor itself first,
 * if it's among them), then those that can't be compared, in their own order. Just `ids` when the
 * anchor can't be compared.
 */
export function orderBySound(
  anchor: string,
  ids: readonly string[],
  features: ReadonlyMap<string, SoundFeatures>,
): string[] {
  const target = features.get(anchor)
  if (!target) return [...ids]
  const comparable = ids.flatMap((id) => {
    const each = features.get(id)
    return each && id !== anchor ? [{ id, features: each }] : []
  })
  const rest = ids.filter((id) => id !== anchor && !features.has(id))
  return [...(ids.includes(anchor) ? [anchor] : []), ...bySound(target, comparable), ...rest]
}

export type SoundOrder =
  | { status: 'loading' }
  /** The one-shots of the samples, closest-sounding first, starting with the target itself. */
  | { status: 'ready'; samples: LibrarySample[] }

/**
 * More like this (tagging.md §5.1): the one-shots among `samples` ordered by how alike they sound
 * to `target`. Null when there's no target.
 */
export function useSoundOrder(
  target: LibrarySample | null,
  samples: readonly LibrarySample[],
): SoundOrder | null {
  const { library } = useDevice()
  const [order, setOrder] = useState<{ key: unknown; samples: LibrarySample[] } | null>(null)

  useEffect(() => {
    if (!target) return
    let live = true
    void loadSoundFeatures(library, [target, ...samples]).then((features) => {
      if (!live) return
      const ids = orderBySound(
        target.id,
        [target.id, ...samples.flatMap((sample) => (sample.id === target.id ? [] : [sample.id]))],
        features,
      ).filter((id) => features.has(id))
      const byId = new Map([target, ...samples].map((sample) => [sample.id, sample]))
      setOrder({ key: { target, samples }, samples: ids.map((id) => byId.get(id)!) })
    })
    return () => {
      live = false
    }
  }, [library, target, samples])

  if (!target) return null
  // A result for another target or list is stale: say it's loading until the new one is in.
  const current = order?.key as { target: LibrarySample; samples: readonly LibrarySample[] }
  if (!order || current.target !== target || current.samples !== samples) {
    return { status: 'loading' }
  }
  return { status: 'ready', samples: order.samples }
}
