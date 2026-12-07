/**
 * Facets (docs/plan/tagging.md §6): what a sample is, measured from what it already stores, so
 * they are always right and never stored.
 */
import { LIMITS } from '@/lib/card/types'
import type { LibrarySample, SampleFacet } from './types'

/** A sample this long or longer is a loop; shorter, a one-shot (tagging.md decision 7). */
export const ONE_SHOT_MAX_SECONDS = 2

/** Facets that can't both hold: turning one on turns its partner off. */
export const FACET_PARTNER: Readonly<Partial<Record<SampleFacet, SampleFacet>>> = {
  'one-shot': 'loop',
  loop: 'one-shot',
  mono: 'stereo',
  stereo: 'mono',
}

type Measured = Pick<LibrarySample, 'md7' | 'derivedFrom'>

/** Whether `sample` is shorter than `ONE_SHOT_MAX_SECONDS`. */
export function isOneShot(sample: Pick<LibrarySample, 'md7'>): boolean {
  const { frames, sampleRate } = sample.md7.info
  return sampleRate > 0 && frames < ONE_SHOT_MAX_SECONDS * sampleRate
}

/** Whether `sample` has `facet`. */
export function hasFacet(sample: Measured, facet: SampleFacet): boolean {
  const { info } = sample.md7
  switch (facet) {
    case 'one-shot':
      return isOneShot(sample)
    case 'loop':
      return !isOneShot(sample)
    case 'fits-sampler':
      return info.frames <= LIMITS.patchSamplerMaxFrames
    case 'mono':
      return info.channels === 1
    case 'stereo':
      return info.channels === 2
    case 'edited':
      return sample.derivedFrom !== undefined
  }
}
