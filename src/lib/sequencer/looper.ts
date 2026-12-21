/**
 * The Drum Looper record: 16 steps, 7 voices. A draft layout, for the firmware owner's review.
 * 65 bytes, integers little-endian:
 *
 *   0  4   ASCII "M7LP"
 *   4  u8  version, 1
 *   5  u16 BPM, 60-400
 *   7  16  steps: bit v set means voice v (0-6) plays; bit 7 is 0
 *  23  7×6 voices: u8 source kind (1 WAV, 2 drum), u16 source value (user slot or GM note),
 *          u8 volume 0-127, u8 pan 0-127 (64 is centre), s8 pitch -12 to 12
 */

const MAGIC = Array.from('M7LP', (char) => char.charCodeAt(0))
const VERSION = 1
const STEP_COUNT = 16
const VOICE_COUNT = 7
const BPM_AT = 5
const STEPS_AT = 7
const VOICES_AT = STEPS_AT + STEP_COUNT
const VOICE_BYTES = 6
const RECORD_BYTES = VOICES_AT + VOICE_COUNT * VOICE_BYTES

const KIND_WAV = 1
const KIND_DRUM = 2

/** GM notes of the drum voices, in the device's order. */
export const LOOPER_DRUM_NOTES: readonly number[] = [
  35, 38, 42, 46, 48, 45, 39, 49, 51, 56, 69, 37, 40, 43, 44, 47, 52, 53, 67, 68, 70,
]

export type LooperSource =
  { readonly kind: 'wav'; readonly slot: number } | { readonly kind: 'drum'; readonly note: number }

export interface LooperVoice {
  readonly source: LooperSource
  readonly volume: number
  readonly pan: number
  readonly pitch: number
}

export interface LooperPattern {
  readonly bpm: number
  /** One mask per step: bit v set means voice v plays. */
  readonly steps: readonly number[]
  readonly voices: readonly LooperVoice[]
}

export type LooperErrorCode = 'bad-magic' | 'bad-version' | 'bad-length' | 'bad-value'

export type DecodedLooper =
  { ok: true; looper: LooperPattern } | { ok: false; error: LooperErrorCode }

const inRange = (value: number, min: number, max: number) =>
  Number.isInteger(value) && value >= min && value <= max

function isSource(source: LooperSource): boolean {
  if (source.kind === 'wav') return inRange(source.slot, 258, 359)
  return source.kind === 'drum' && LOOPER_DRUM_NOTES.includes(source.note)
}

/** Whether the record can hold the pattern. */
function fits({ bpm, steps, voices }: LooperPattern): boolean {
  return (
    inRange(bpm, 60, 400) &&
    steps.length === STEP_COUNT &&
    steps.every((mask) => inRange(mask, 0, 0x7f)) &&
    voices.length === VOICE_COUNT &&
    voices.every(
      ({ source, volume, pan, pitch }) =>
        isSource(source) &&
        inRange(volume, 0, 127) &&
        inRange(pan, 0, 127) &&
        inRange(pitch, -12, 12),
    )
  )
}

/** The device's factory beat. */
export function defaultLooper(): LooperPattern {
  return {
    bpm: 120,
    steps: Array.from({ length: STEP_COUNT }, (_, step) => {
      const kick = step % 4 === 0 ? 1 : 0
      const snare = step % 8 === 4 ? 2 : 0
      const hat = step % 2 === 0 ? 4 : 0
      return kick | snare | hat
    }),
    voices: LOOPER_DRUM_NOTES.slice(0, VOICE_COUNT).map((note) => ({
      source: { kind: 'drum', note },
      volume: 100,
      pan: 64,
      pitch: 0,
    })),
  }
}

export function decodeLooper(bytes: Uint8Array): DecodedLooper {
  const fail = (error: LooperErrorCode): DecodedLooper => ({ ok: false, error })
  // Magic and version come before length, so a longer later version reads as bad-version.
  if (bytes.length <= MAGIC.length) return fail('bad-length')
  if (MAGIC.some((byte, i) => bytes[i] !== byte)) return fail('bad-magic')
  if (bytes[MAGIC.length] !== VERSION) return fail('bad-version')
  if (bytes.length !== RECORD_BYTES) return fail('bad-length')

  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const voices: LooperVoice[] = []
  for (let at = VOICES_AT; at < RECORD_BYTES; at += VOICE_BYTES) {
    const kind = view.getUint8(at)
    if (kind !== KIND_WAV && kind !== KIND_DRUM) return fail('bad-value')
    const value = view.getUint16(at + 1, true)
    voices.push({
      source: kind === KIND_WAV ? { kind: 'wav', slot: value } : { kind: 'drum', note: value },
      volume: view.getUint8(at + 3),
      pan: view.getUint8(at + 4),
      pitch: view.getInt8(at + 5),
    })
  }
  const looper: LooperPattern = {
    bpm: view.getUint16(BPM_AT, true),
    steps: Array.from(bytes.subarray(STEPS_AT, VOICES_AT)),
    voices,
  }
  return fits(looper) ? { ok: true, looper } : fail('bad-value')
}

export function encodeLooper(pattern: LooperPattern): Uint8Array<ArrayBuffer> {
  if (!fits(pattern)) throw new RangeError('looper pattern out of range')
  const bytes = new Uint8Array(RECORD_BYTES)
  const view = new DataView(bytes.buffer)
  bytes.set(MAGIC)
  view.setUint8(MAGIC.length, VERSION)
  view.setUint16(BPM_AT, pattern.bpm, true)
  bytes.set(pattern.steps, STEPS_AT)
  pattern.voices.forEach(({ source, volume, pan, pitch }, i) => {
    const at = VOICES_AT + i * VOICE_BYTES
    view.setUint8(at, source.kind === 'wav' ? KIND_WAV : KIND_DRUM)
    view.setUint16(at + 1, source.kind === 'wav' ? source.slot : source.note, true)
    view.setUint8(at + 3, volume)
    view.setUint8(at + 4, pan)
    view.setInt8(at + 5, pitch)
  })
  return bytes
}
