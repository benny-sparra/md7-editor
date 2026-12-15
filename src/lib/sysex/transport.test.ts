import { describe, expect, it, vi } from 'vitest'
import { VirtualMidiAccess, createVirtualMd7 } from '@/lib/midi/virtual-md7'
import { midiTransport } from '@/lib/sysex/transport'

function setup() {
  const md7 = createVirtualMd7()
  const access = new VirtualMidiAccess([md7])
  const transport = midiTransport(access, md7.input.id, md7.input.id)
  const onMessage = vi.fn()
  const onClose = vi.fn()
  const detach = transport.subscribe(onMessage, onClose)
  return { md7, access, transport, onMessage, onClose, detach }
}

describe('midiTransport', () => {
  it('sends to the output', () => {
    const { access, transport } = setup()
    const message = Uint8Array.of(0xf0, 0x7d, 0xf7)
    transport.send(message)
    expect(access.sent).toEqual([message])
  })

  it('passes on SysEx only', () => {
    const sysex = Uint8Array.of(0xf0, 0x7d, 0xf7)
    const listeners: ((bytes: Uint8Array, timestamp: number) => void)[] = []
    const { access } = setup()
    vi.spyOn(access, 'listen').mockImplementation((_, listener) => {
      listeners.push(listener)
      return () => {}
    })
    const onMessage = vi.fn()
    midiTransport(access, 'in', 'out').subscribe(onMessage, vi.fn())
    listeners[0](Uint8Array.of(0x90, 60, 100), 0)
    listeners[0](sysex, 0)
    expect(onMessage.mock.calls).toEqual([[sysex]])
  })

  it('says when the device goes, and then refuses to send', () => {
    const { md7, transport, onClose } = setup()
    md7.disconnect()
    expect(onClose).toHaveBeenCalled()
    expect(() => transport.send(Uint8Array.of(0xf0, 0xf7))).toThrow('disconnected')
  })

  it('detaches', () => {
    const { md7, onClose, detach } = setup()
    detach()
    md7.disconnect()
    expect(onClose).not.toHaveBeenCalled()
  })
})
