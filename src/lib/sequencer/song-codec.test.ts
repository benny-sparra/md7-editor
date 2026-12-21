import { describe, expect, it } from 'vitest'

import { setTrack, toggleEvent } from './edit'
import { decodeSong, encodeSong } from './song-codec'
import { SEQ_KEYS, emptySong, type Song } from './song'

const NO_KIT = Array.from({ length: SEQ_KEYS }, () => [0, 0, 0, 0xff]).flat()
const HEADER = [0x4d, 0x37, 0x53, 0x51, 1, 0, 120, 0, 6, 0]
const TRACK = [0, 1, 0, 0, 0, 127, 0, 0, 127, 0, 64, 0, 64, ...NO_KIT]
const EMPTY_TRACK = [...TRACK, 4, 0, 0, 0, 0, 0, 0]
const ONE_NOTE_STEPS = [4, 0, 0, 0, 1, 4, 0, 48, 0, 100, 1, 0, 0]

/** The golden vector of docs/upstream/sequencer-sysex-spec.md: E4 on track 1, step 2. */
const ONE_NOTE = Uint8Array.from([
  ...HEADER,
  ...TRACK,
  ...ONE_NOTE_STEPS,
  ...EMPTY_TRACK,
  ...EMPTY_TRACK,
  ...EMPTY_TRACK,
])
const FIRST_TRACK = HEADER.length
const FIRST_KIT = FIRST_TRACK + 13
const FIRST_EVENTS = FIRST_KIT + SEQ_KEYS * 4

const oneNote = () => toggleEvent(emptySong(), 0, 1, 4)

/** `ONE_NOTE` with some of its bytes changed. */
function broken(at: number, ...values: number[]) {
  const bytes = ONE_NOTE.slice()
  bytes.set(values, at)
  return decodeSong(bytes)
}

describe('song codec', () => {
  it('writes and reads the golden vector', () => {
    expect(encodeSong(oneNote())).toEqual(ONE_NOTE)
    expect(decodeSong(ONE_NOTE)).toEqual({ ok: true, song: oneNote() })
  })

  it('round-trips a song using every field', () => {
    const song: Song = {
      ...setTrack(emptySong(), 3, {
        type: 'sampler',
        bars: 99,
        octave: -2,
        patch: 257,
        volume: 5,
        muted: true,
        effects: { attack: 1, lowPass: 2, highPass: 3, pitch: 88, release: 4, pan: 5 },
        kit: Array.from({ length: SEQ_KEYS }, (_, key) =>
          key % 2 ? { kind: 'wav', slot: 258 + key } : { kind: 'drum', note: 35 + key },
        ),
        events: [
          { step: 0, key: 0, tick: 95, duration: 65535, velocity: 1, quantised: false },
          { step: 0, key: 12, tick: 0, duration: 24, velocity: 127, quantised: true },
          { step: 890, key: 5, tick: 3, duration: 1, velocity: 100, quantised: false },
        ],
      }),
      selectedTrack: 3,
      bpm: 180,
      timeSignature: 17,
      freeTiming: true,
    }
    expect(decodeSong(encodeSong(song))).toEqual({ ok: true, song })
  })

  it('leaves out events past the end of the loop', () => {
    const song = toggleEvent(oneNote(), 0, 4, 4)
    expect(encodeSong(song)).toEqual(ONE_NOTE)
  })

  it('refuses a song cut short anywhere, or with bytes left over', () => {
    for (let length = 0; length < ONE_NOTE.length; length++) {
      expect(decodeSong(ONE_NOTE.subarray(0, length))).toEqual({ ok: false, error: 'bad-length' })
    }
    expect(decodeSong(Uint8Array.from([...ONE_NOTE, 0]))).toEqual({
      ok: false,
      error: 'bad-length',
    })
  })

  it('refuses another format, a later version and a song the MD-7 cut short', () => {
    expect(broken(0, 0x4e)).toEqual({ ok: false, error: 'bad-magic' })
    expect(broken(4, 2)).toEqual({ ok: false, error: 'bad-version' })
    expect(broken(FIRST_EVENTS + 2, 1)).toEqual({ ok: false, error: 'incomplete' })
  })

  it.each([
    ['selected track', 5, [4]],
    ['slow BPM', 6, [49, 0]],
    ['fast BPM', 6, [181, 0]],
    ['time signature', 8, [18]],
    ['free timing', 9, [2]],
    ['track type', FIRST_TRACK, [2]],
    ['no bars', FIRST_TRACK + 1, [0]],
    ['too many bars', FIRST_TRACK + 1, [100]],
    ['octave', FIRST_TRACK + 2, [3]],
    ['patch', FIRST_TRACK + 3, [2, 1]],
    ['volume', FIRST_TRACK + 5, [128]],
    ['mute', FIRST_TRACK + 6, [2]],
    ['effect', FIRST_TRACK + 7, [128]],
    ['pitch', FIRST_TRACK + 10, [39]],
    ['kit kind', FIRST_KIT, [3]],
    ['kit slot', FIRST_KIT, [1, 1, 1]],
    ['kit drum note', FIRST_KIT, [2, 128, 0]],
    ['steps past the loop', FIRST_EVENTS, [5, 0]],
    ['events on a step', FIRST_EVENTS + 4, [14]],
    ['key', FIRST_EVENTS + 5, [13]],
    ['tick', FIRST_EVENTS + 6, [96]],
    ['velocity', FIRST_EVENTS + 9, [128]],
    ['flags', FIRST_EVENTS + 10, [2]],
  ])('refuses a bad %s', (_name, at, values) => {
    expect(broken(at, ...values)).toEqual({ ok: false, error: 'bad-value' })
  })

  it('refuses the same key twice on a step', () => {
    const event = [4, 0, 48, 0, 100, 1]
    const bytes = [...ONE_NOTE]
    bytes.splice(FIRST_EVENTS + 4, 1, 2, ...event)
    expect(decodeSong(Uint8Array.from(bytes))).toEqual({ ok: false, error: 'bad-value' })
  })
})
