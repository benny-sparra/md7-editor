/**
 * Plays a user patch across the keys as the MD-7 does (ref 04 §8.2): the slot's trimmed sample, each
 * key transposing it from C4 on top of the slot's own tuning, with a voice for every key held.
 */
import { useCallback, useEffect, useRef, useState } from 'react'

import { KIT_FIRST_NOTE, type SlotRecord } from '@/lib/card/types'
import { playbackRate, trimSeconds, wavToAudioBuffer } from '@/lib/device/audio'
import { useDevice } from '@/lib/device/device-provider'
import { toDeviceErrorCode, type DeviceErrorCode } from '@/lib/device/errors'
import { speakers } from '@/lib/device/heard'
import type { AudioContextLike, AudioSourceLike } from '@/lib/device/types'
import type { NoteSender } from '@/lib/patches/preview'
import { readWavInfo } from '@/lib/wav/read'
import type { AudioSource } from './use-set'

/** Leaves room for a chord before it clips. */
const GAIN = 0.6

/** What was read and from where, so a changed file is read again. */
interface Loaded {
  source: AudioSource
  file: string
  sample: string | undefined
  buffer: Promise<AudioBuffer | DeviceErrorCode>
}

export function useSampleNotes() {
  const device = useDevice()
  const [error, setError] = useState<DeviceErrorCode | null>(null)
  const context = useRef<AudioContextLike | null>(null)
  const loaded = useRef<Loaded | null>(null)
  const playing = useRef(new Map<number, AudioSourceLike>())

  useEffect(() => {
    const voices = playing.current
    return () => {
      voices.forEach((node) => node.stop())
      voices.clear()
      void context.current?.close()
      context.current = null
      loaded.current = null
    }
  }, [])

  const open = useCallback(
    async (
      source: AudioSource,
      record: SlotRecord,
      /** The Library sample behind the slot's file. */
      sample: string | undefined,
    ): Promise<NoteSender | null> => {
      setError(null)
      // Made before anything is waited for, while this is still the user's gesture.
      context.current ??= device.createAudioContext()
      const audio = context.current
      if (!audio) {
        setError('audio.unavailable')
        return null
      }
      const { file } = record
      const last = loaded.current
      if (last?.source !== source || last.file !== file || last.sample !== sample) {
        loaded.current = { source, file, sample, buffer: read(audio, source, file) }
      }
      const entry = loaded.current!
      const buffer = await entry.buffer
      if (typeof buffer === 'string') {
        // Read again on the next press.
        if (loaded.current === entry) loaded.current = null
        setError(buffer)
        return null
      }
      if (audio.state === 'suspended') await audio.resume()
      if (context.current !== audio) return null

      const { offset, duration } = trimSeconds(
        record.start,
        record.end,
        buffer.length,
        buffer.sampleRate,
      )
      const stop = (note: number) => {
        playing.current.get(note)?.stop()
        playing.current.delete(note)
      }
      return {
        noteOn: (note) => {
          stop(note)
          const node = audio.createBufferSource()
          node.buffer = buffer
          node.playbackRate.value = playbackRate(
            record.pitch.base_note + note - KIT_FIRST_NOTE,
            record.pitch.fine_cents,
          )
          const gain = audio.createGain()
          gain.gain.value = GAIN
          node.connect(gain)
          gain.connect(speakers(audio))
          node.addEventListener('ended', () => {
            if (playing.current.get(note) === node) playing.current.delete(note)
          })
          node.start(0, offset, duration)
          playing.current.set(note, node)
        },
        noteOff: stop,
      }
    },
    [device],
  )

  return { open, error }
}

async function read(
  audio: AudioContextLike,
  source: AudioSource,
  file: string,
): Promise<AudioBuffer | DeviceErrorCode> {
  let bytes: Uint8Array
  try {
    bytes = await source.read(file)
  } catch (failure) {
    return toDeviceErrorCode(failure)
  }
  const header = readWavInfo(bytes, bytes.length)
  if (header.status !== 'ok') return 'wav.unreadable'
  try {
    return await wavToAudioBuffer(audio, bytes, header.info)
  } catch {
    return 'audio.decode-failed'
  }
}
