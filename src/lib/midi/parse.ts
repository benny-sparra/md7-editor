/**
 * A stateful parser from raw MIDI bytes to typed events.
 *
 * The MD-7 sends notes, a velocity mirror CC after every note on and note off, CC123 and, with
 * newer firmware, its Free Play settings (`md7-control.ts`), never with running status (ref 02 §4). The parser still handles the whole MIDI 1.0
 * byte stream, so a keyboard or DAW standing in for the device, or a future firmware, can't
 * confuse it.
 */

/** The CC the firmware sends right after each note on (`Bn 69 vel`) and note off (`Bn 69 00`). */
export const CC_VELOCITY_MIRROR = 105
/** The mirror's number in older firmware. Newer firmware uses CC1 for MOD. */
const CC_VELOCITY_MIRROR_OLD = 1
/** CC123, the firmware's panic (`Bn 7B 00`). */
export const CC_ALL_NOTES_OFF = 123

interface EventBase {
  /** The complete message, status byte first. */
  bytes: readonly number[]
  timestamp: number
}

interface NoteOnEvent extends EventBase {
  type: 'note-on'
  /** 1..16, as on the device's MIDI page. */
  channel: number
  note: number
  velocity: number
}

interface NoteOffEvent extends EventBase {
  type: 'note-off'
  channel: number
  note: number
  /** Release velocity; 0 for a note on with velocity 0. */
  velocity: number
}

interface ControlChangeEvent extends EventBase {
  type: 'cc'
  channel: number
  controller: number
  value: number
  /**
   * The note whose velocity mirror this is (ref 02 §4), when it directly follows that note's
   * note on or note off on the same channel with the matching value. `undefined` for any other CC.
   */
  mirrorOf?: number
}

/** Every other complete message: program change, pitch bend, system messages, SysEx. */
export interface OtherMidiEvent extends EventBase {
  type: 'other'
}

export type MidiEvent = NoteOnEvent | NoteOffEvent | ControlChangeEvent | OtherMidiEvent

/** Data bytes after a channel voice status, indexed by the status's high nibble minus 8. */
const CHANNEL_DATA_LENGTHS = [2, 2, 2, 2, 1, 1, 2] as const

/** Data bytes after a system common status (0xF0–0xF7); SysEx is handled separately. */
function systemCommonDataLength(status: number): number {
  if (status === 0xf1 || status === 0xf3) return 1
  if (status === 0xf2) return 2
  return 0
}

const SYSEX_START = 0xf0
const SYSEX_END = 0xf7
/** Far above any real message. Without a limit, one that never ends would grow until the page ran out of memory. */
const MAX_SYSEX_BYTES = 1024 * 1024

export class MidiParser {
  /** Status of the message being assembled, or of the last channel message (running status). */
  private status: number | null = null
  private data: number[] = []
  private expected = 0
  private sysex: number[] | null = null
  /** The mirror the firmware sends next, if the last message was a note on or note off. */
  private pendingMirror: { channel: number; note: number; value: number } | null = null

  /** Parses a chunk of bytes. Messages may span chunks; incomplete ones wait for the next chunk. */
  push(bytes: ArrayLike<number>, timestamp = 0): MidiEvent[] {
    const events: MidiEvent[] = []
    for (let i = 0; i < bytes.length; i++) {
      const event = this.pushByte(bytes[i] & 0xff, timestamp)
      if (event) events.push(event)
    }
    return events
  }

  /** Forgets running status, partial messages and any pending mirror, as after a disconnect. */
  reset(): void {
    this.status = null
    this.data = []
    this.expected = 0
    this.sysex = null
    this.pendingMirror = null
  }

  private pushByte(byte: number, timestamp: number): MidiEvent | null {
    // System real-time bytes may appear anywhere, even inside other messages.
    if (byte >= 0xf8) return { type: 'other', bytes: [byte], timestamp }

    if (this.sysex) {
      if (byte === SYSEX_END) {
        const bytes = [...this.sysex, byte]
        this.sysex = null
        return this.other(bytes, timestamp)
      }
      if (byte < 0x80) {
        // Dropped once too long; the rest of its bytes have no status, so they're dropped too.
        if (this.sysex.length < MAX_SYSEX_BYTES) this.sysex.push(byte)
        else this.sysex = null
        return null
      }
      // Any other status byte ends an unterminated SysEx; drop it and carry on.
      this.sysex = null
    }

    if (byte === SYSEX_START) {
      this.status = null
      this.sysex = [byte]
      return null
    }

    if (byte >= 0x80) {
      this.data = []
      if (byte >= 0xf0) {
        // System common: clears running status.
        this.expected = systemCommonDataLength(byte)
        if (this.expected === 0) {
          this.status = null
          return this.other([byte], timestamp)
        }
        this.status = byte
        return null
      }
      this.status = byte
      this.expected = CHANNEL_DATA_LENGTHS[(byte >> 4) - 8]
      return null
    }

    // A data byte with no status to apply it to is dropped.
    if (this.status === null) return null
    this.data.push(byte)
    if (this.data.length < this.expected) return null

    const status = this.status
    const bytes = [status, ...this.data]
    this.data = []
    if (status >= 0xf0) {
      this.status = null
      return this.other(bytes, timestamp)
    }
    return this.channelMessage(bytes, timestamp)
  }

  private other(bytes: number[], timestamp: number): OtherMidiEvent {
    this.pendingMirror = null
    return { type: 'other', bytes, timestamp }
  }

  private channelMessage(bytes: number[], timestamp: number): MidiEvent {
    const [status, d1, d2] = bytes
    const channel = (status & 0x0f) + 1
    const pending = this.pendingMirror
    this.pendingMirror = null

    const kind = status & 0xf0
    // Note on with velocity 0 is a note off.
    if (kind === 0x90 && d2 > 0) {
      this.pendingMirror = { channel, note: d1, value: d2 }
      return { type: 'note-on', channel, note: d1, velocity: d2, bytes, timestamp }
    }
    switch (kind) {
      case 0x80:
      case 0x90:
        this.pendingMirror = { channel, note: d1, value: 0 }
        return { type: 'note-off', channel, note: d1, velocity: d2, bytes, timestamp }
      case 0xb0: {
        const event: ControlChangeEvent = {
          type: 'cc',
          channel,
          controller: d1,
          value: d2,
          bytes,
          timestamp,
        }
        if (
          pending &&
          (d1 === CC_VELOCITY_MIRROR || d1 === CC_VELOCITY_MIRROR_OLD) &&
          pending.channel === channel &&
          pending.value === d2
        ) {
          event.mirrorOf = pending.note
        }
        return event
      }
      default:
        return { type: 'other', bytes, timestamp }
    }
  }
}
