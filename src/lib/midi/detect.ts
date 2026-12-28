/** Picks MD-7 ports out of a list of MIDI inputs (ref 02 §1–3). */
import { MD7_PORT_NAMES, type MidiInputInfo } from '@/lib/midi/midi-access'

type Md7Transport = 'usb' | 'ble'

export interface Md7InputMatch {
  input: MidiInputInfo
  transport: Md7Transport
}

const normalise = (name: string) => name.toUpperCase()

/**
 * Returns the inputs whose names contain `MD-7`, best first: connected before disconnected, then
 * USB (`MD-7 MIDI + HID`) before BLE (`MD-7 MIDI`). Only one transport is active at a time on the
 * device (ref 02 §3), but a host can still list a stale port. Hosts may decorate names (a
 * `2- ` prefix on Windows, a port suffix elsewhere), so matching is by substring.
 */
export function findMd7Inputs(inputs: readonly MidiInputInfo[]): Md7InputMatch[] {
  const usb = normalise(MD7_PORT_NAMES.usb)
  const matches: Md7InputMatch[] = []
  for (const input of inputs) {
    const name = normalise(input.name)
    if (!name.includes('MD-7')) continue
    matches.push({ input, transport: name.includes(usb) ? 'usb' : 'ble' })
  }
  const rank = ({ input, transport }: Md7InputMatch) =>
    (input.state === 'connected' ? 0 : 2) + (transport === 'usb' ? 0 : 1)
  return matches.sort((a, b) => rank(a) - rank(b))
}

/**
 * The id of the connected MD-7 USB port, if there is one. SysEx features use only USB: the MD-7
 * doesn't offer them all over Bluetooth.
 */
export function connectedUsbPort(ports: readonly MidiInputInfo[]): string | undefined {
  return findMd7Inputs(ports).find(
    ({ input, transport }) => transport === 'usb' && input.state === 'connected',
  )?.input.id
}
