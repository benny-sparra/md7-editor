/** What a session needs from a connection, and the one over Web MIDI's ports. */
import type { MidiAccess } from '@/lib/midi/midi-access'

export interface SysexTransport {
  /** Sends one complete message now. Throws if the device has gone. */
  send(bytes: Uint8Array): void
  /** Receives every complete SysEx message, and hears once the device goes. Returns a detach. */
  subscribe(onMessage: (bytes: Uint8Array) => void, onClose: () => void): () => void
}

/**
 * The transport over one input and output of a `MidiAccess` (`WebMidiAccess` in the app). Access
 * must have been asked for with SysEx.
 */
export function midiTransport(
  access: MidiAccess,
  inputId: string,
  outputId: string,
): SysexTransport {
  const connected = () =>
    access.inputs().some((port) => port.id === inputId && port.state === 'connected') &&
    access.outputs().some((port) => port.id === outputId && port.state === 'connected')
  return {
    send(bytes) {
      // `MidiAccess.send` ignores a port that has gone.
      if (!connected()) throw new Error('disconnected')
      access.send(outputId, bytes)
    },
    subscribe(onMessage, onClose) {
      const stopListening = access.listen(inputId, (bytes) => {
        // Notes and controllers share the port.
        if (bytes[0] === 0xf0) onMessage(bytes)
      })
      const stopWatching = access.onInputsChanged(() => {
        if (!connected()) onClose()
      })
      return () => {
        stopListening()
        stopWatching()
      }
    },
  }
}
