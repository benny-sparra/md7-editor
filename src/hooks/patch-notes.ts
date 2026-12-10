/**
 * Where a patch's notes go, for Play and for the on-screen keyboard: the MD-7 over MIDI once its
 * firmware plays notes sent to it and one is connected, and otherwise the browser's synth.
 */
import type { Device } from '@/lib/device/types'
import { findMd7Inputs } from '@/lib/midi/detect'
import { sendMidi } from '@/lib/midi/sent'
import { midiNotes, type NoteSender } from '@/lib/patches/preview'
import type { PatchSynth } from '@/lib/patches/synth'

/** Synths that have loaded, so only the first note says it is loading. */
const loaded = new WeakSet<PatchSynth>()

/**
 * Whatever will play the notes, the browser's synth loaded with the AMY string `wire` if it's to
 * be that; null if `cancelled` came true while waiting. Rejects with a `PatchSynthError`. Call
 * from a user gesture.
 */
export async function openPatchNotes(
  device: Device,
  wire: string,
  {
    deviceSupported,
    onLoading,
    cancelled = () => false,
  }: { deviceSupported: boolean; onLoading: () => void; cancelled?: () => boolean },
): Promise<NoteSender | null> {
  if (deviceSupported) {
    try {
      const midi = await device.requestMidi()
      if (cancelled()) return null
      // Outputs carry the same port names as inputs, so the input matcher finds them too.
      const output = findMd7Inputs(midi.outputs())[0]?.input
      if (output) return midiNotes((bytes) => sendMidi(midi, output.id, bytes))
    } catch {
      // With no MIDI there is still the browser to play it in.
      if (cancelled()) return null
    }
  }
  const { synth } = device
  if (!loaded.has(synth)) onLoading()
  await synth.load()
  loaded.add(synth)
  if (cancelled()) return null
  synth.playPatch(wire)
  return synth
}
