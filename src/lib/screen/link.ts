/**
 * The text channel to Board A's USB console. On the device it is Web Serial on the Power In port
 * (ref 02 §6); the emulator answers with a demo page instead (`demo.ts`).
 */

/** A line-based text channel: what the screen mirror needs from a transport. */
export interface ScreenLink {
  /** Sends one console command. Board A reads lines of up to 23 characters. */
  send(command: string): Promise<void>
  close(): Promise<void>
}

export interface LinkCallbacks {
  /** Console text as it arrives, in any chunking. */
  onText: (text: string) => void
  /** The link ended without `close()`: the cable came out or the port failed. */
  onLost: () => void
}

/** Opens a link. Rejects with `ScreenLinkError`. */
export type LinkOpener = (callbacks: LinkCallbacks) => Promise<ScreenLink>

export type ScreenLinkErrorCode = 'unsupported' | 'cancelled' | 'open-failed'

export class ScreenLinkError extends Error {
  readonly code: ScreenLinkErrorCode
  constructor(code: ScreenLinkErrorCode) {
    super(code)
    this.code = code
    this.name = 'ScreenLinkError'
  }
}

/** A command line as sent. Board A's buffer holds 23 characters before the line end. */
export function checkCommand(command: string): string {
  if (!/^[\x21-\x7e]{1,23}$/.test(command)) {
    throw new RangeError('A console command is 1 to 23 printable ASCII characters')
  }
  return `${command}\n`
}

// Web Serial isn't in TypeScript's DOM library yet; these are the parts the link uses.
interface SerialPortFilter {
  usbVendorId?: number
  usbProductId?: number
}
interface SerialPortLike {
  open(options: { baudRate: number }): Promise<void>
  close(): Promise<void>
  readonly readable: ReadableStream<Uint8Array> | null
  readonly writable: WritableStream<Uint8Array> | null
}
interface SerialLike {
  requestPort(options?: { filters?: SerialPortFilter[] }): Promise<SerialPortLike>
}

/** The ESP32-S3's built-in USB-Serial-JTAG: Board A's console (and Board C's, on its port). */
const BOARD_CONSOLE_FILTER: SerialPortFilter = { usbVendorId: 0x303a, usbProductId: 0x1001 }

export function webSerial(): SerialLike | null {
  if (typeof navigator === 'undefined') return null
  return (navigator as Navigator & { serial?: SerialLike }).serial ?? null
}

/** Opens Board A's console with Web Serial: the browser asks the user to pick the port. */
export function webSerialOpener(serial: SerialLike | null = webSerial()): LinkOpener {
  return async ({ onText, onLost }) => {
    if (!serial) throw new ScreenLinkError('unsupported')
    let port: SerialPortLike
    try {
      port = await serial.requestPort({ filters: [BOARD_CONSOLE_FILTER] })
    } catch {
      // The chooser was dismissed, or no matching port was there to pick.
      throw new ScreenLinkError('cancelled')
    }
    try {
      // USB-Serial-JTAG ignores the rate, but `open` needs one.
      await port.open({ baudRate: 115200 })
    } catch {
      throw new ScreenLinkError('open-failed')
    }
    const reader = port.readable?.getReader()
    const writer = port.writable?.getWriter()
    if (!reader || !writer) {
      await port.close().catch(() => {})
      throw new ScreenLinkError('open-failed')
    }
    let closing = false
    const decoder = new TextDecoder()
    void (async () => {
      try {
        for (;;) {
          const { value, done } = await reader.read()
          if (done) break
          onText(decoder.decode(value, { stream: true }))
        }
      } catch {
        // A read error means the device went away; reported below.
      }
      if (!closing) onLost()
    })()
    const encoder = new TextEncoder()
    return {
      async send(command) {
        await writer.write(encoder.encode(checkCommand(command)))
      },
      async close() {
        closing = true
        await reader.cancel().catch(() => {})
        reader.releaseLock()
        await writer.close().catch(() => {})
        writer.releaseLock()
        await port.close().catch(() => {})
      },
    }
  }
}
