/**
 * The MD-7's 4-track sequencer song: what it holds and its limits (docs/reference/05 §4). Steps
 * count from 0 over the whole loop; a step is one beat of the time signature.
 */
import { KIT_KEYS } from '@/lib/card/types'

export const TRACKS = 4
export const SEQ_KEYS = KIT_KEYS
export const MAX_BARS = 99
export const MIN_BPM = 50
export const MAX_BPM = 180
export const LAST_PATCH = 257
export const DEFAULT_VELOCITY = 100
const TICKS_PER_WHOLE = 192

/** The device's time signatures, in its order: a song stores the index. */
export const TIME_SIGNATURES = [
  ...[1, 2, 3].map((beats) => ({ beats, unit: 2 })),
  ...[1, 2, 3, 4, 5, 6].map((beats) => ({ beats, unit: 4 })),
  ...[1, 2, 3, 4, 5, 6, 7, 8, 9].map((beats) => ({ beats, unit: 8 })),
] as const

/** Where a step's last tick can be: the longest step is a half note. */
export const MAX_TICK = TICKS_PER_WHOLE / 2 - 1

export interface SeqEvent {
  readonly step: number
  /** 0 to 12, C4 to C5. */
  readonly key: number
  /** How far into the step it starts, in 48ths of a quarter note. */
  readonly tick: number
  /** How long it is held, in the same ticks. */
  readonly duration: number
  readonly velocity: number
  /** Recorded on the grid, rather than freely. */
  readonly quantised: boolean
}

/** What a key of a sampler track plays. */
export type KitSound =
  | { readonly kind: 'none' }
  /** `slot` is a user sample slot, 258 to 359, of the set the song belongs to. */
  | { readonly kind: 'wav'; readonly slot: number }
  /** `note` is a General MIDI drum note. */
  | { readonly kind: 'drum'; readonly note: number }

interface TrackEffects {
  readonly attack: number
  readonly lowPass: number
  readonly highPass: number
  /** 40 to 88: two to a semitone, 64 for none. */
  readonly pitch: number
  readonly release: number
  readonly pan: number
}

export interface SeqTrack {
  readonly type: 'notes' | 'sampler'
  readonly bars: number
  readonly octave: number
  readonly patch: number
  readonly volume: number
  readonly muted: boolean
  readonly effects: TrackEffects
  readonly kit: readonly KitSound[]
  /**
   * At most one per step and key. Events past the end of the loop are kept, as on the device, so
   * a shorter loop can be made longer again; a saved song leaves them out.
   */
  readonly events: readonly SeqEvent[]
}

export interface Song {
  readonly selectedTrack: number
  readonly bpm: number
  /** Index into `TIME_SIGNATURES`. */
  readonly timeSignature: number
  /** Records exactly when a key is pressed, not on the step. */
  readonly freeTiming: boolean
  readonly tracks: readonly SeqTrack[]
}

export const ticksPerStep = (song: Song) =>
  TICKS_PER_WHOLE / TIME_SIGNATURES[song.timeSignature].unit

export const stepsPerBar = (song: Song) => TIME_SIGNATURES[song.timeSignature].beats

export const loopSteps = (song: Song, track: number) => song.tracks[track].bars * stepsPerBar(song)

/** The song an MD-7 starts with: four empty one-bar tracks in 4/4. */
export function emptySong(): Song {
  return {
    selectedTrack: 0,
    bpm: 120,
    timeSignature: 6,
    freeTiming: false,
    tracks: Array.from({ length: TRACKS }, () => ({
      type: 'notes',
      bars: 1,
      octave: 0,
      patch: 0,
      volume: 127,
      muted: false,
      effects: { attack: 0, lowPass: 127, highPass: 0, pitch: 64, release: 0, pan: 64 },
      kit: Array.from({ length: SEQ_KEYS }, () => ({ kind: 'none' as const })),
      events: [],
    })),
  }
}
