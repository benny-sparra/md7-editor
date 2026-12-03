/**
 * The patch preview: C3, E3, G3 (C4 = 60), half a second each, sent to the MD-7 as MIDI notes.
 *
 * Current firmware accepts no MIDI (ref 02 §4), so the preview is switched off until it does. It
 * plays whichever patch the MD-7 has loaded: choosing the row's patch first needs a patch-change
 * message the firmware doesn't define yet.
 */

/** Turn on once firmware plays notes it receives over MIDI. */
export const PATCH_PREVIEW_SUPPORTED = false

const PREVIEW_NOTES = [48, 52, 55] as const
export const PREVIEW_NOTE_MS = 500
const VELOCITY = 100

export type SendMidi = (bytes: Uint8Array) => void

export interface PreviewTimers {
  setTimeout(callback: () => void, ms: number): unknown
  clearTimeout(handle: unknown): void
}

const noteOn = (channel: number, note: number) =>
  Uint8Array.of(0x90 | (channel - 1), note, VELOCITY)
const noteOff = (channel: number, note: number) => Uint8Array.of(0x80 | (channel - 1), note, 0)

/**
 * Plays the preview notes one after another on `channel` (1..16) and calls `onEnd` after the last
 * one stops. Returns a stop function that silences the sounding note and cancels the rest.
 */
export function playPatchPreview(
  send: SendMidi,
  onEnd: () => void,
  { channel = 1, timers = globalThis as PreviewTimers } = {},
): () => void {
  const handles: unknown[] = []
  let sounding: number | null = null
  PREVIEW_NOTES.forEach((note, step) => {
    handles.push(
      timers.setTimeout(() => {
        if (sounding !== null) send(noteOff(channel, sounding))
        send(noteOn(channel, note))
        sounding = note
      }, step * PREVIEW_NOTE_MS),
    )
  })
  handles.push(
    timers.setTimeout(() => {
      if (sounding !== null) send(noteOff(channel, sounding))
      sounding = null
      onEnd()
    }, PREVIEW_NOTES.length * PREVIEW_NOTE_MS),
  )
  return () => {
    for (const handle of handles) timers.clearTimeout(handle)
    if (sounding !== null) send(noteOff(channel, sounding))
    sounding = null
  }
}
