/**
 * The patch preview: four short notes, then a chord held long enough for a slow attack to swell.
 * The notes go to the MD-7 as MIDI, or to the browser's synth (`./synth`) with no MD-7 to play
 * them.
 *
 * Current firmware accepts no MIDI (ref 02 §4), so the MD-7 route is switched off until it does.
 * It plays whichever patch the MD-7 has loaded: choosing the row's patch first needs a
 * patch-change message the firmware doesn't define yet.
 */

/** Turn on once firmware plays notes it receives over MIDI. */
export const PATCH_PREVIEW_SUPPORTED = false

/** The phrase: each note with when it starts and stops, in ms (C4 = 60). */
const PHRASE: readonly (readonly [note: number, from: number, to: number])[] = [
  [48, 0, 220], // C3
  [55, 250, 470], // G3
  [64, 500, 720], // E4
  [62, 750, 1000], // D4
  // C, G and E together, held.
  [48, 1050, 2900],
  [55, 1050, 2900],
  [64, 1050, 2900],
]
export const PREVIEW_MS = 2900
const VELOCITY = 100

export type SendMidi = (bytes: Uint8Array) => void

/** Whatever plays the preview's notes. */
export interface NoteSender {
  noteOn(note: number): void
  noteOff(note: number): void
}

export interface PreviewTimers {
  setTimeout(callback: () => void, ms: number): unknown
  clearTimeout(handle: unknown): void
}

/** The notes as MIDI messages on `channel` (1..16). */
export function midiNotes(send: SendMidi, channel = 1): NoteSender {
  return {
    noteOn: (note) => send(Uint8Array.of(0x90 | (channel - 1), note, VELOCITY)),
    noteOff: (note) => send(Uint8Array.of(0x80 | (channel - 1), note, 0)),
  }
}

/**
 * Plays the preview's phrase and calls `onEnd` after its last note stops. Returns a stop function
 * that releases the sounding notes and cancels the rest.
 */
export function playPatchPreview(
  notes: NoteSender,
  onEnd: () => void,
  { timers = globalThis as PreviewTimers } = {},
): () => void {
  const sounding = new Set<number>()
  const release = (note: number) => {
    if (sounding.delete(note)) notes.noteOff(note)
  }
  const handles = PHRASE.flatMap(([note, from, to]) => [
    timers.setTimeout(() => {
      sounding.add(note)
      notes.noteOn(note)
    }, from),
    timers.setTimeout(() => release(note), to),
  ])
  handles.push(timers.setTimeout(onEnd, PREVIEW_MS))
  return () => {
    for (const handle of handles) timers.clearTimeout(handle)
    sounding.forEach(release)
  }
}
