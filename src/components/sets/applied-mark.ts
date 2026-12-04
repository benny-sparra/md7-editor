/** Whether the active Set is on a card as it stands (docs/plan/sets-build.md §2). */
import { useEffect, useState } from 'react'

import { serialiseLoadInfo } from '@/lib/card/serialise'
import type { SetRecord } from '@/lib/sets/types'
import { sha256Hex } from '@/lib/workspace/samples-shared'

/**
 * `never` for a Set never applied to a card, `changed` when its manifest differs from the one its
 * last apply wrote, `applied` when it matches, and `null` with no Set or while the hash is worked
 * out.
 */
export function useAppliedMark(record: SetRecord | null): 'applied' | 'never' | 'changed' | null {
  const text = record ? serialiseLoadInfo(record.info) : null
  const applied = record?.applied?.manifestHash ?? null
  const [hashed, setHashed] = useState<{ text: string; hash: string } | null>(null)

  useEffect(() => {
    if (text === null || applied === null) return
    let live = true
    void sha256Hex(text).then((hash) => {
      if (live) setHashed({ text, hash })
    })
    return () => {
      live = false
    }
  }, [text, applied])

  if (!record || text === null) return null
  if (applied === null) return 'never'
  if (hashed?.text !== text) return null
  return hashed.hash === applied ? 'applied' : 'changed'
}
