/**
 * What the editor sends to change the MD-7's sound: Bank Select and Program Change to load a
 * patch, and a CC for each of the Free Play sound controls. The MD-7 acts on them in Free Play,
 * on the channel set on its MIDI / USB page (md7_sound_engine_amy `doc/midi_implementation.md`
 * §3). Newer firmware sends the same messages back: all of them when asked with CC119, and each
 * one as it's changed on the MD-7 (§4). Older firmware says nothing.
 */

const MD7_SOUND_CCS = {
  filterType: 104,
  cutoff: 74,
  resonance: 71,
  filterEnv: 102,
  keyTracking: 103,
  attack: 73,
  decay: 75,
  sustain: 79,
  release: 72,
  mod: 1,
  vibrato: 77,
} as const

export type Md7SoundControl = keyof typeof MD7_SOUND_CCS

/** Factory patches and user slots. */
const PATCHES = 360

const controlChange = (channel: number, cc: number, value: number) =>
  Uint8Array.of(0xb0 | (channel - 1), cc, value)

/** Loads `patch` (0..359) on `channel` (1..16): the bank of 128, then the program in it. */
export function md7PatchSelect(patch: number, channel: number): Uint8Array[] {
  if (!Number.isInteger(patch) || patch < 0 || patch >= PATCHES) return []
  return [
    controlChange(channel, 0, Math.floor(patch / 128)),
    Uint8Array.of(0xc0 | (channel - 1), patch % 128),
  ]
}

/** Sets one sound control to `value` (0..127) on `channel` (1..16). */
export function md7SoundChange(
  control: Md7SoundControl,
  value: number,
  channel: number,
): Uint8Array {
  const clamped = Math.min(127, Math.max(0, Math.round(value)))
  return controlChange(channel, MD7_SOUND_CCS[control], clamped)
}

/** The filter types in the MD-7's order. Each takes a quarter of the CC's range. */
export const MD7_FILTER_TYPES = ['LP12', 'LP24', 'BP', 'HP'] as const

/** The CC value in the middle of filter type `position`'s quarter. */
export const md7FilterTypeValue = (position: number) => position * 32 + 16

/** Asks the MD-7 on `channel` (1..16) for its patch and every sound control. */
export const md7StateRequest = (channel: number) => controlChange(channel, 119, 0)

export type Md7Report =
  | { type: 'bank'; bank: number }
  | { type: 'program'; program: number }
  | { type: 'sound'; control: Md7SoundControl; value: number }

/** What one message from the MD-7 on `channel` says about its settings, if anything. */
export function md7Report(bytes: readonly number[], channel: number): Md7Report | null {
  const [status, d1, d2] = bytes
  if ((status & 0x0f) !== channel - 1) return null
  if ((status & 0xf0) === 0xc0) return { type: 'program', program: d1 }
  if ((status & 0xf0) !== 0xb0) return null
  if (d1 === 0) return { type: 'bank', bank: d2 }
  const control = (Object.keys(MD7_SOUND_CCS) as Md7SoundControl[]).find(
    (key) => MD7_SOUND_CCS[key] === d1,
  )
  return control ? { type: 'sound', control, value: d2 } : null
}
