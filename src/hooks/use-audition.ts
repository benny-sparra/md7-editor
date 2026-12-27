/**
 * Audition with Web Audio (docs/v1-spec.md §5.1, §5.3): plays a slot from the card or a library
 * sample with its trim and transpose. The audio context comes from the device and is made on the
 * first play, which should be in a user gesture.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'

import { KIT_FIRST_NOTE, type SlotRecord } from '@/lib/card/types'
import { playbackRate, trimSeconds, wavToAudioBuffer } from '@/lib/device/audio'
import { useDevice } from '@/lib/device/device-provider'
import { toDeviceErrorCode, type DeviceErrorCode } from '@/lib/device/errors'
import { speakers } from '@/lib/device/heard'
import type { AudioContextLike, AudioSourceLike } from '@/lib/device/types'
import { readWavInfo } from '@/lib/wav/read'
import type { AudioSource } from './use-set'

interface PlayOptions {
  /** Trim in frames; `end` 0 means end of file. */
  start?: number
  end?: number
  /** Transpose, −24..24. */
  semitones?: number
  cents?: number
  /** Loops the trimmed part until stopped. */
  loop?: boolean
}

/** A playing slot's trim and tuning, changed while it plays. */
interface Retune {
  start: number
  end: number
  semitones: number
  cents: number
}

export interface AuditionState {
  /** What is playing: `slot:<n>`, `sample:<id>`, `file:<path>` or a `playBytes` key. */
  playing: string | null
  error: DeviceErrorCode | null
}

export interface AuditionActions {
  /** Plays a slot's file from the card with the slot's trim and tuning. */
  playSlot: (
    store: AudioSource,
    record: SlotRecord,
    options?: { loop?: boolean },
  ) => Promise<boolean>
  /** Plays a WAV on the card as it is, untrimmed and untransposed. */
  playFile: (store: AudioSource, path: string) => Promise<boolean>
  /** Plays WAV bytes not saved anywhere yet, such as an edit's result, as they are. */
  playBytes: (key: string, bytes: Uint8Array, options?: { loop?: boolean }) => Promise<boolean>
  /** Plays a library sample's MD-7 copy. */
  playSample: (id: string, options?: PlayOptions) => Promise<boolean>
  stop: () => void
  /**
   * The frame of the file now playing, read from the audio clock, or null when nothing plays.
   * Cheap enough to call every animation frame.
   */
  position: () => number | null
  /** Moves the trim and tuning of what is playing, without restarting it. */
  retune: (change: Retune) => void
  /** Turns looping on or off for what is playing; off lets the current pass finish. */
  setLoop: (loop: boolean) => void
}

export function useAudition(): { state: AuditionState; actions: AuditionActions } {
  const device = useDevice()
  const [playing, setPlaying] = useState<string | null>(null)
  const [error, setError] = useState<DeviceErrorCode | null>(null)
  const context = useRef<AudioContextLike | null>(null)
  const source = useRef<AudioSourceLike | null>(null)
  // The current play: from context time `at` it was at `frame`, moving `speed` frames a second
  // through the region `start`..`end` of a file of `frames` frames at `rate`.
  const started = useRef<{
    at: number
    frame: number
    start: number
    end: number
    speed: number
    rate: number
    frames: number
    loop: boolean
  } | null>(null)
  // Bumped by every play and stop, so a play still loading knows it was superseded.
  const latest = useRef(0)

  const stop = useCallback(() => {
    latest.current++
    const current = source.current
    source.current = null
    started.current = null
    current?.stop()
    setPlaying(null)
  }, [])

  const position = useCallback(() => {
    const play = started.current
    const audio = context.current
    if (!play || !audio) return null
    const frame = play.frame + Math.max(0, audio.currentTime - play.at) * play.speed
    if (!play.loop || frame < play.end) return Math.min(frame, play.end)
    const length = play.end - play.start
    return length > 0 ? play.start + ((frame - play.start) % length) : play.start
  }, [])

  // Restarts the position's clock from where it is now, before changing speed or region.
  const reanchor = useCallback(() => {
    const play = started.current
    const audio = context.current
    const frame = position()
    if (!play || !audio || frame === null) return null
    play.at = audio.currentTime
    play.frame = frame
    return play
  }, [position])

  const retune = useCallback(
    (change: Retune) => {
      const node = source.current
      const play = reanchor()
      if (!node || !play) return
      const { offset, duration } = trimSeconds(change.start, change.end, play.frames, play.rate)
      play.start = offset * play.rate
      play.end = (offset + duration) * play.rate
      node.playbackRate.value = playbackRate(KIT_FIRST_NOTE + change.semitones, change.cents)
      play.speed = play.rate * node.playbackRate.value
      if (play.loop) {
        node.loopStart = offset
        node.loopEnd = offset + duration
        // Past the new end, the source wraps to the loop's start; follow it.
        if (play.frame >= play.end || play.frame < play.start) play.frame = play.start
      }
    },
    [reanchor],
  )

  const setLoop = useCallback(
    (loop: boolean) => {
      const node = source.current
      const play = reanchor()
      const audio = context.current
      if (!node || !play || !audio || play.loop === loop) return
      play.loop = loop
      node.loop = loop
      if (loop) {
        node.loopStart = play.start / play.rate
        node.loopEnd = play.end / play.rate
      } else {
        // Without the loop it would run on to the end of the file, so stop at the region's end.
        node.stop(audio.currentTime + Math.max(0, play.end - play.frame) / play.speed)
      }
    },
    [reanchor],
  )

  useEffect(
    () => () => {
      source.current?.stop()
      source.current = null
      void context.current?.close()
      context.current = null
    },
    [],
  )

  const play = useCallback(
    async (key: string, read: () => Promise<Uint8Array>, options: PlayOptions) => {
      stop()
      const token = latest.current
      setError(null)
      context.current ??= device.createAudioContext()
      const audio = context.current
      if (!audio) {
        setError('audio.unavailable')
        return false
      }
      let bytes: Uint8Array
      try {
        bytes = await read()
      } catch (failure) {
        setError(toDeviceErrorCode(failure))
        return false
      }
      const header = readWavInfo(bytes, bytes.length)
      if (header.status !== 'ok') {
        setError('wav.unreadable')
        return false
      }
      let buffer: AudioBuffer
      try {
        buffer = await wavToAudioBuffer(audio, bytes, header.info)
        if (audio.state === 'suspended') await audio.resume()
      } catch {
        setError('audio.decode-failed')
        return false
      }
      const { info } = header
      const { offset, duration } = trimSeconds(
        options.start ?? 0,
        options.end ?? 0,
        info.frames,
        info.sampleRate,
      )
      const node = audio.createBufferSource()
      node.buffer = buffer
      node.playbackRate.value = playbackRate(
        KIT_FIRST_NOTE + (options.semitones ?? 0),
        options.cents ?? 0,
      )
      node.connect(speakers(audio))
      node.addEventListener('ended', () => {
        if (source.current !== node) return
        source.current = null
        started.current = null
        setPlaying(null)
      })
      // A newer play or a stop came while this one was loading.
      if (token !== latest.current) return false
      source.current = node
      if (options.loop) {
        node.loop = true
        node.loopStart = offset
        node.loopEnd = offset + duration
        node.start(0, offset)
      } else {
        node.start(0, offset, duration)
      }
      started.current = {
        at: audio.currentTime,
        frame: offset * info.sampleRate,
        start: offset * info.sampleRate,
        end: (offset + duration) * info.sampleRate,
        speed: info.sampleRate * node.playbackRate.value,
        rate: info.sampleRate,
        frames: info.frames,
        loop: Boolean(options.loop),
      }
      setPlaying(key)
      return true
    },
    [device, stop],
  )

  const actions = useMemo<AuditionActions>(
    () => ({
      playSlot: (store, record, options = {}) =>
        play(`slot:${record.slot}`, () => store.read(record.file), {
          start: record.start,
          end: record.end,
          semitones: record.pitch.base_note - KIT_FIRST_NOTE,
          cents: record.pitch.fine_cents,
          loop: options.loop,
        }),
      playFile: (store, path) => play(`file:${path}`, () => store.read(path), {}),
      playBytes: (key, bytes, options = {}) => play(key, async () => bytes, { loop: options.loop }),
      playSample: (id, options = {}) =>
        play(`sample:${id}`, () => device.library.readMd7(id), options),
      stop,
      position,
      retune,
      setLoop,
    }),
    [device, play, stop, position, retune, setLoop],
  )
  return { state: { playing, error }, actions }
}
