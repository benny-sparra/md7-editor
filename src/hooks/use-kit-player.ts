/**
 * Plays the Set's kit as the MD-7's Beat & Sampler kit plays the card (ref 04 §8.1), for playing
 * along from the device's keys: four voices (`KitVoices`), each slot's trim and tuning, velocity
 * as loudness, and letting go of a key cuts its sample. Samples are decoded ahead while `ready`,
 * so a press sounds at once.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'

import type { SlotRecord } from '@/lib/card/types'
import { playbackRate, trimSeconds, wavToAudioBuffer } from '@/lib/device/audio'
import { useDevice } from '@/lib/device/device-provider'
import { toDeviceErrorCode, type DeviceErrorCode } from '@/lib/device/errors'
import { speakers } from '@/lib/device/heard'
import { KIT_VOICES, KitVoices } from '@/lib/device/kit-voices'
import type { AudioContextLike, AudioSourceLike } from '@/lib/device/types'
import { readWavInfo } from '@/lib/wav/read'
import type { KitPad } from './use-kit'
import type { AudioSource } from './use-set'

export interface KitPlayerActions {
  /** Plays a kit key (0 = C4) at a MIDI velocity, 1..127. Empty keys stay silent. */
  noteOn: (key: number, velocity: number) => void
  /** Cuts the key's sample, as letting go of the key does on the MD-7. */
  noteOff: (key: number) => void
  /** Cuts everything, as the MD-7's panic or a disconnect does. */
  stopAll: () => void
}

/** A decoded file, or the error code saying why it can't play. */
type Loaded = AudioBuffer | DeviceErrorCode

export function useKitPlayer(
  source: AudioSource,
  pads: readonly KitPad[],
  /** Decode the kit's samples now, because notes may come at any moment. */
  ready: boolean,
  /** Library sample id by lower-cased card path, as `source` reads them. */
  files: Readonly<Record<string, string>>,
): { error: DeviceErrorCode | null; actions: KitPlayerActions } {
  const device = useDevice()
  const [error, setError] = useState<DeviceErrorCode | null>(null)
  const context = useRef<AudioContextLike | null>(null)
  const voices = useRef(new KitVoices())
  const nodes = useRef<(AudioSourceLike | null)[]>(Array(KIT_VOICES).fill(null))
  // Decoded audio by Library sample id, which never changes what it holds. A path does: an edit,
  // another Set or a save in another tab can bind it to another sample.
  const buffers = useRef(new Map<string, Promise<Loaded>>())
  // Bumped by each press and release of a key, so a press still loading knows it was let go.
  const presses = useRef<number[]>([])
  const padsRef = useRef(pads)
  padsRef.current = pads
  const filesRef = useRef(files)
  filesRef.current = files

  const audioId = useCallback(
    (record: SlotRecord) => filesRef.current[record.file.toLowerCase()] ?? record.file,
    [],
  )

  const audio = useCallback(() => {
    context.current ??= device.createAudioContext()
    return context.current
  }, [device])

  const load = useCallback(
    (record: SlotRecord): Promise<Loaded> => {
      const id = audioId(record)
      const cached = buffers.current.get(id)
      if (cached) return cached
      const loading = (async (): Promise<Loaded> => {
        const target = audio()
        if (!target) return 'audio.unavailable'
        let bytes: Uint8Array
        try {
          bytes = await source.read(record.file)
        } catch (failure) {
          return toDeviceErrorCode(failure)
        }
        const header = readWavInfo(bytes, bytes.length)
        if (header.status !== 'ok') return 'wav.unreadable'
        try {
          return await wavToAudioBuffer(target, bytes, header.info)
        } catch {
          return 'audio.decode-failed'
        }
      })()
      buffers.current.set(id, loading)
      // A failure isn't kept, so the next press or edit tries again.
      void loading.then((loaded) => {
        if (typeof loaded === 'string' && buffers.current.get(id) === loading) {
          buffers.current.delete(id)
        }
      })
      return loading
    },
    [audio, audioId, source],
  )

  const stopVoice = useCallback((index: number | null) => {
    if (index === null) return
    nodes.current[index]?.stop()
    nodes.current[index] = null
  }, [])

  const stopAll = useCallback(() => {
    presses.current = presses.current.map((count) => count + 1)
    for (let index = 0; index < KIT_VOICES; index++) stopVoice(index)
    voices.current.clear()
  }, [stopVoice])

  useEffect(() => {
    buffers.current = new Map()
  }, [source])

  useEffect(() => {
    const used = new Set(pads.flatMap((pad) => (pad.record ? [audioId(pad.record)] : [])))
    for (const id of buffers.current.keys()) if (!used.has(id)) buffers.current.delete(id)
    if (!ready) return
    for (const pad of pads) if (pad.record) void load(pad.record)
  }, [ready, pads, files, audioId, load])

  useEffect(
    () => () => {
      for (const node of nodes.current) node?.stop()
      void context.current?.close()
      context.current = null
    },
    [],
  )

  const noteOn = useCallback(
    (key: number, velocity: number) => {
      const record = padsRef.current[key]?.record
      if (!record) return
      const press = (presses.current[key] = (presses.current[key] ?? 0) + 1)
      void load(record).then(async (loaded) => {
        const target = context.current
        if (typeof loaded === 'string' || !target) {
          setError(typeof loaded === 'string' ? loaded : 'audio.unavailable')
          return
        }
        if (target.state === 'suspended') await target.resume()
        // Let go while it loaded.
        if (presses.current[key] !== press) return
        const { offset, duration } = trimSeconds(
          record.start,
          record.end,
          loaded.length,
          loaded.sampleRate,
        )
        const rate = playbackRate(record.pitch.base_note, record.pitch.fine_cents)
        const now = target.currentTime
        const index = voices.current.start(key, now, now + duration / rate)
        stopVoice(index)
        const node = target.createBufferSource()
        node.buffer = loaded
        node.playbackRate.value = rate
        const gain = target.createGain()
        gain.gain.value = velocity / 127
        node.connect(gain)
        gain.connect(speakers(target))
        node.start(0, offset, duration)
        nodes.current[index] = node
        setError(null)
      })
    },
    [load, stopVoice],
  )

  const noteOff = useCallback(
    (key: number) => {
      presses.current[key] = (presses.current[key] ?? 0) + 1
      stopVoice(voices.current.release(key))
    },
    [stopVoice],
  )

  const actions = useMemo(() => ({ noteOn, noteOff, stopAll }), [noteOn, noteOff, stopAll])
  return { error, actions }
}
