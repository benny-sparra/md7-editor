import { describe, expect, it, vi } from 'vitest'

import { junoFactoryPatch } from './juno'
import { junoToAmy } from './juno-amy'
import { PREVIEW_NOTE_MS, playPatchPreview } from './preview'
import { PatchSynthError, createAmySynth, createSilentSynth, toSynthErrorCode } from './synth'

function fakeEngine() {
  const sent: string[] = []
  const load = vi.fn(() => Promise.resolve({ send: (message: string) => void sent.push(message) }))
  return { sent, load }
}

describe('createAmySynth', () => {
  it('loads the engine only when asked, and only once', async () => {
    const { load } = fakeEngine()
    const synth = createAmySynth(load)
    synth.stop()
    expect(load).not.toHaveBeenCalled()
    await Promise.all([synth.load(), synth.load()])
    await synth.load()
    expect(load).toHaveBeenCalledOnce()
  })

  it('stores the patch as a user patch and loads it on synth 1 with four voices', async () => {
    const { sent, load } = fakeEngine()
    const synth = createAmySynth(load)
    await synth.load()
    const wire = junoToAmy(junoFactoryPatch(0))
    synth.playPatch(wire)
    expect(sent).toEqual([`K1024u${wire}`, 'i1K1024iv4Z'])
  })

  it('sends the patch again on every play, so an edit is heard', async () => {
    const { sent, load } = fakeEngine()
    const synth = createAmySynth(load)
    await synth.load()
    const factory = junoFactoryPatch(0)
    synth.playPatch(junoToAmy(factory))
    synth.playPatch(junoToAmy({ ...factory, vcfFreq: 20 }))
    expect(sent[2]).toBe(`K1024u${junoToAmy({ ...factory, vcfFreq: 20 })}`)
    expect(sent[2]).not.toBe(sent[0])
  })

  it('plays the preview’s C3, E3 and G3', async () => {
    vi.useFakeTimers()
    const { sent, load } = fakeEngine()
    const synth = createAmySynth(load)
    await synth.load()
    playPatchPreview(synth, () => {})
    vi.advanceTimersByTime(PREVIEW_NOTE_MS * 3)
    expect(sent).toEqual(['i1n48l1Z', 'i1n48l0Z', 'i1n52l1Z', 'i1n52l0Z', 'i1n55l1Z', 'i1n55l0Z'])
    vi.useRealTimers()
  })

  it('releases only the sounding notes on stop', async () => {
    const { sent, load } = fakeEngine()
    const synth = createAmySynth(load)
    await synth.load()
    synth.noteOn(48)
    synth.noteOn(52)
    synth.noteOff(48)
    sent.length = 0
    synth.stop()
    synth.stop()
    expect(sent).toEqual(['i1n52l0Z'])
  })

  it('passes a load failure on, and tries again next time', async () => {
    const { sent, load } = fakeEngine()
    load.mockRejectedValueOnce(new PatchSynthError('synth.start-failed'))
    const synth = createAmySynth(load)
    await expect(synth.load()).rejects.toMatchObject({ code: 'synth.start-failed' })
    await synth.load()
    synth.noteOn(48)
    expect(sent).toEqual(['i1n48l1Z'])
  })

  it('gives every failure a code', () => {
    expect(toSynthErrorCode(new PatchSynthError('synth.not-isolated'))).toBe('synth.not-isolated')
    expect(toSynthErrorCode(new TypeError('chunk'))).toBe('synth.load-failed')
  })

  it('has a silent stand-in for the emulator', async () => {
    const synth = createSilentSynth()
    await synth.load()
    expect(() => synth.playPatch('v0Z')).not.toThrow()
  })
})
