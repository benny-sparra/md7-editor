/**
 * The song format (docs/upstream/sequencer-sysex-spec.md §1): `M7SQ`, then the bytes the MD-7
 * already keeps in its own memory (md7_display `main/modes/mode_sequencer.c:1942`). Integers are
 * little-endian. Decoding treats its input as untrusted and returns a code, never throws.
 */
import {
  LAST_PATCH,
  MAX_BARS,
  MAX_BPM,
  MAX_TICK,
  MIN_BPM,
  SEQ_KEYS,
  TIME_SIGNATURES,
  TRACKS,
  loopSteps,
  type KitSound,
  type SeqEvent,
  type SeqTrack,
  type Song,
} from '@/lib/sequencer/song'

const MAGIC = [0x4d, 0x37, 0x53, 0x51]
const VERSION = 1
const NO_BANK = 0xff
const FIRST_SLOT = 258
const LAST_SLOT = 359

type SongErrorCode =
  | 'bad-magic'
  | 'bad-version'
  /** Cut short, or more bytes than the song needs. */
  | 'bad-length'
  | 'bad-value'
  /** The MD-7 ran out of room and left steps out. */
  | 'incomplete'

export type SongResult = { ok: true; song: Song } | { ok: false; error: SongErrorCode }

class SongFailure extends Error {
  readonly code: SongErrorCode

  constructor(code: SongErrorCode) {
    super(code)
    this.name = 'SongFailure'
    this.code = code
  }
}

class SongReader {
  private at = 0
  private readonly bytes: Uint8Array

  constructor(bytes: Uint8Array) {
    this.bytes = bytes
  }

  get done() {
    return this.at === this.bytes.length
  }

  u8(min = 0, max = 0xff): number {
    if (this.done) throw new SongFailure('bad-length')
    return within(this.bytes[this.at++], min, max)
  }

  u16(min = 0, max = 0xffff): number {
    const low = this.u8()
    return within(low + this.u8() * 256, min, max)
  }

  s8(min: number, max: number): number {
    const byte = this.u8()
    return within(byte > 127 ? byte - 256 : byte, min, max)
  }

  flag(): boolean {
    return this.u8(0, 1) === 1
  }
}

function within(value: number, min: number, max: number): number {
  if (value < min || value > max) throw new SongFailure('bad-value')
  return value
}

function readKitSound(reader: SongReader): KitSound {
  const kind = reader.u8(0, 2)
  const value = reader.u16()
  // The playback bank it was loaded into: the MD-7 picks one again when it loads the song.
  reader.u8()
  if (kind === 0) return { kind: 'none' }
  if (kind === 1) return { kind: 'wav', slot: within(value, FIRST_SLOT, LAST_SLOT) }
  return { kind: 'drum', note: within(value, 0, 127) }
}

function readEvents(reader: SongReader, loop: number): SeqEvent[] {
  // Fewer steps than the loop has means the rest are empty.
  const steps = reader.u16(0, loop)
  if (reader.flag()) throw new SongFailure('incomplete')
  const events: SeqEvent[] = []
  for (let step = 0; step < steps; step++) {
    const keys = new Set<number>()
    for (let left = reader.u8(0, SEQ_KEYS); left > 0; left--) {
      const key = reader.u8(0, SEQ_KEYS - 1)
      if (keys.has(key)) throw new SongFailure('bad-value')
      keys.add(key)
      events.push({
        step,
        key,
        // Up to the longest step, not this song's: a new time signature leaves ticks as they were.
        tick: reader.u8(0, MAX_TICK),
        duration: reader.u16(),
        velocity: reader.u8(0, 127),
        quantised: reader.flag(),
      })
    }
  }
  return events
}

function readTrack(reader: SongReader, beats: number): SeqTrack {
  const type = reader.u8(0, 1) === 1 ? 'sampler' : 'notes'
  const bars = reader.u8(1, MAX_BARS)
  return {
    type,
    bars,
    octave: reader.s8(-2, 2),
    patch: reader.u16(0, LAST_PATCH),
    volume: reader.u8(0, 127),
    muted: reader.flag(),
    effects: {
      attack: reader.u8(0, 127),
      lowPass: reader.u8(0, 127),
      highPass: reader.u8(0, 127),
      pitch: reader.u8(40, 88),
      release: reader.u8(0, 127),
      pan: reader.u8(0, 127),
    },
    kit: Array.from({ length: SEQ_KEYS }, () => readKitSound(reader)),
    events: readEvents(reader, bars * beats),
  }
}

export function decodeSong(bytes: Uint8Array): SongResult {
  const reader = new SongReader(bytes)
  try {
    if (MAGIC.some((byte) => reader.u8() !== byte)) throw new SongFailure('bad-magic')
    if (reader.u8() !== VERSION) throw new SongFailure('bad-version')
    const selectedTrack = reader.u8(0, TRACKS - 1)
    const bpm = reader.u16(MIN_BPM, MAX_BPM)
    const timeSignature = reader.u8(0, TIME_SIGNATURES.length - 1)
    const freeTiming = reader.flag()
    const { beats } = TIME_SIGNATURES[timeSignature]
    const tracks = Array.from({ length: TRACKS }, () => readTrack(reader, beats))
    if (!reader.done) throw new SongFailure('bad-length')
    return { ok: true, song: { selectedTrack, bpm, timeSignature, freeTiming, tracks } }
  } catch (error) {
    if (!(error instanceof SongFailure)) throw error
    return { ok: false, error: error.code }
  }
}

/** The song's bytes, without events past the end of a track's loop. Expects a valid song. */
export function encodeSong(song: Song): Uint8Array {
  const out: number[] = [...MAGIC, VERSION]
  const u16 = (value: number) => out.push(value & 0xff, value >> 8)

  out.push(song.selectedTrack)
  u16(song.bpm)
  out.push(song.timeSignature, song.freeTiming ? 1 : 0)
  song.tracks.forEach((track, index) => {
    out.push(track.type === 'sampler' ? 1 : 0, track.bars, track.octave & 0xff)
    u16(track.patch)
    out.push(track.volume, track.muted ? 1 : 0)
    const { attack, lowPass, highPass, pitch, release, pan } = track.effects
    out.push(attack, lowPass, highPass, pitch, release, pan)
    for (const sound of track.kit) {
      out.push({ none: 0, wav: 1, drum: 2 }[sound.kind])
      u16(sound.kind === 'wav' ? sound.slot : sound.kind === 'drum' ? sound.note : 0)
      out.push(NO_BANK)
    }
    const steps = loopSteps(song, index)
    u16(steps)
    out.push(0)
    const byStep = Array.from({ length: steps }, (): SeqEvent[] => [])
    for (const event of track.events) byStep[event.step]?.push(event)
    for (const events of byStep) {
      out.push(events.length)
      for (const event of events.toSorted((a, b) => a.key - b.key)) {
        out.push(event.key, event.tick)
        u16(event.duration)
        out.push(event.velocity, event.quantised ? 1 : 0)
      }
    }
  })
  return Uint8Array.from(out)
}
