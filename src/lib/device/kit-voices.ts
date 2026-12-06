/**
 * Which voice plays a kit key, as the MD-7's Beat & Sampler kit chooses one (ref 04 §8.1): four
 * voices; a key takes back the voice it already has, else the first silent voice, else the next
 * voice in turn is cut short. Times are seconds on any one clock, such as an audio context's.
 */

/** The streamed sampler's voices (`SAMPLER_VOICES`, ref 04 §8.1). */
export const KIT_VOICES = 4

interface Voice {
  key: number
  /** When it falls silent by itself, at the end of its trimmed sample. */
  until: number
}

export class KitVoices {
  #voices: (Voice | null)[] = Array.from({ length: KIT_VOICES }, () => null)
  #nextSteal = 0

  /** The voice that plays `key` from `now` until `until`. Whatever it was playing stops. */
  start(key: number, now: number, until: number): number {
    // The firmware reuses a key's voice only while it sounds; reusing it after it ends too keeps
    // one voice per key, so a release always finds the voice that's playing.
    let index = this.#voices.findIndex((voice) => voice?.key === key)
    if (index < 0) index = this.#voices.findIndex((voice) => voice === null || voice.until <= now)
    if (index < 0) {
      index = this.#nextSteal
      this.#nextSteal = (this.#nextSteal + 1) % KIT_VOICES
    }
    this.#voices[index] = { key, until }
    return index
  }

  /** Frees the voice playing `key`, as letting go of the key cuts it; null if it has none. */
  release(key: number): number | null {
    const index = this.#voices.findIndex((voice) => voice?.key === key)
    if (index < 0) return null
    this.#voices[index] = null
    return index
  }

  /** Frees every voice. */
  clear(): void {
    this.#voices.fill(null)
    this.#nextSteal = 0
  }
}
