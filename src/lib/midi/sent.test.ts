import { describe, expect, it, vi } from 'vitest'

import { sendMidi, subscribeSentMidi } from './sent'
import { VirtualMidiAccess, createVirtualMd7 } from './virtual-md7'

describe('sendMidi', () => {
  it('sends the message and tells listeners until they leave', () => {
    const midi = new VirtualMidiAccess([createVirtualMd7()])
    const send = vi.spyOn(midi, 'send')
    const listener = vi.fn()
    const unsubscribe = subscribeSentMidi(listener)
    const bytes = Uint8Array.of(0x90, 60, 100)

    sendMidi(midi, 'out', bytes)
    expect(send).toHaveBeenCalledWith('out', bytes)
    expect(listener).toHaveBeenCalledWith(expect.objectContaining({ type: 'note-on' }))

    unsubscribe()
    sendMidi(midi, 'out', bytes)
    expect(listener).toHaveBeenCalledOnce()
  })
})
