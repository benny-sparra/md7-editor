/**
 * Standard SysEx files for the factory patches' source synths, so an edited patch can go to a
 * Juno-106, a DX7 or a tool such as Dexed. The MD-7 firmware can't receive patches yet (ref 08 §3).
 *
 * Sources:
 * - Juno-106: the owner's manual MIDI implementation (§3.1, §3.4), as quoted by M. Friesen, "The ST
 *   and the Roland Juno-106 synthesizer", ST-Log 33 (June 1989), p. 64:
 *   https://www.atarimagazines.com/st-log/issue33/64_1_THE_ST_AND_THE_ROLAND_JUNO_106_SYNTHESIZER.php
 * - DX7: the Yamaha DX7 MIDI data format sheet, as compiled by E. Macpherson (1993) in Dexed's
 *   `doc/sysex-format.txt` (https://github.com/asb2m10/dexed), checked against Dexed's
 *   `source/core/Cartridge.cpp` packing code.
 */
import { decodeDx7, dx7FactoryVoice, encodeDx7, type Dx7Voice } from './dx7'
import { JUNO_SLIDERS, decodeJuno, encodeJuno, type JunoPatch } from './juno'

/** Why a SysEx message could not be written or read. Components turn these codes into text. */
export type SysexErrorCode =
  /** The message, or the number of voices, is the wrong size. */
  | 'length'
  /** Not the expected F0 … F7 framing, manufacturer or format. */
  | 'header'
  | 'checksum'
  /** A channel, patch number or parameter is outside what the format can carry. */
  | 'out-of-range'

export class SysexError extends Error {
  readonly code: SysexErrorCode

  constructor(code: SysexErrorCode, options?: { cause?: unknown }) {
    super(code, options)
    this.name = 'SysexError'
    this.code = code
  }
}

const SOX = 0xf0
const EOX = 0xf7

function assertRange(value: number, max: number) {
  if (!Number.isInteger(value) || value < 0 || value > max) throw new SysexError('out-of-range')
}

// --- Juno-106 -------------------------------------------------------------------------------------

/**
 * `F0 41 30 0n pp` + 18 bytes of tone data + `F7`. `30` is the patch dump a Juno-106 sends when a
 * patch is selected (with its Function switch at III), `n` the MIDI channel 0–15 and `pp` the
 * patch number 0–127 (A11 = 0 … B88 = 127). A Juno receiving it loads the sound into its edit
 * buffer without writing memory. `31` (manual mode) and `32` (one parameter) are not written.
 */
const JUNO_SYSEX_BYTES = 5 + 18 + 1
const ROLAND = 0x41
const JUNO_PATCH_DUMP = 0x30

export interface JunoSysex {
  readonly patch: JunoPatch
  /** MIDI channel, 0–15. */
  readonly channel: number
  /** 0–127; the factory set uses its own patch index. */
  readonly patchNumber: number
}

/** A Juno-106 patch dump, 24 bytes. */
export function encodeJunoSysex(
  patch: JunoPatch,
  { channel = 0, patchNumber = 0 }: { channel?: number; patchNumber?: number } = {},
): Uint8Array {
  assertRange(channel, 15)
  assertRange(patchNumber, 127)
  for (const name of JUNO_SLIDERS) assertRange(patch[name], 127)
  const bytes = new Uint8Array(JUNO_SYSEX_BYTES)
  bytes.set([SOX, ROLAND, JUNO_PATCH_DUMP, channel, patchNumber])
  bytes.set(encodeJuno(patch), 5)
  bytes[JUNO_SYSEX_BYTES - 1] = EOX
  return bytes
}

/** Reads a Juno-106 patch dump. */
export function decodeJunoSysex(bytes: ArrayLike<number>): JunoSysex {
  if (bytes.length !== JUNO_SYSEX_BYTES) throw new SysexError('length')
  if (
    bytes[0] !== SOX ||
    bytes[1] !== ROLAND ||
    bytes[2] !== JUNO_PATCH_DUMP ||
    bytes[3] > 15 ||
    bytes[JUNO_SYSEX_BYTES - 1] !== EOX
  ) {
    throw new SysexError('header')
  }
  const data = Array.from({ length: 18 }, (_, i) => bytes[5 + i])
  if (bytes[4] > 127 || data.some((b) => b > 127)) throw new SysexError('out-of-range')
  try {
    return { patch: decodeJuno(data), channel: bytes[3], patchNumber: bytes[4] }
  } catch (cause) {
    // Switch byte 1 selects no DCO range.
    throw new SysexError('out-of-range', { cause })
  }
}

// --- DX7 ------------------------------------------------------------------------------------------

const YAMAHA = 0x43
/** `F0 43 0n 00 01 1B`: format 0, one voice, 155 (0x01 0x1B in 7-bit halves) bytes. */
const DX7_VOICE_HEADER = [SOX, YAMAHA, 0x00, 0x00, 0x01, 0x1b] as const
/** `F0 43 0n 09 20 00`: format 9, 32 voices, 4096 (0x20 0x00) bytes. */
const DX7_BANK_HEADER = [SOX, YAMAHA, 0x00, 0x09, 0x20, 0x00] as const
const HEADER_BYTES = 6
const CHANNEL_AT = 2
/** The 155 voice parameters; VCED byte 155, the operator on/off mask, is never dumped. */
const VCED_BYTES = 155
const VMEM_BYTES = 128
const BANK_VOICES = 32
const BANK_DATA = BANK_VOICES * VMEM_BYTES
const OP_VCED = 21
const OP_VMEM = 17
const GLOBAL_VCED = 6 * OP_VCED
const GLOBAL_VMEM = 6 * OP_VMEM
const ALL_OPERATORS_ON = 0x3f

/** The largest value each VCED parameter takes, per the data sheet. */
const VCED_MAX: readonly number[] = [
  ...Array.from({ length: 6 }, () => [
    ...Array<number>(11).fill(99), // EG rates and levels, break point, left and right depth
    3, // left curve
    3, // right curve
    7, // rate scaling
    3, // amp mod sensitivity
    7, // key velocity sensitivity
    99, // output level
    1, // mode
    31, // coarse
    99, // fine
    14, // detune
  ]).flat(),
  ...Array<number>(8).fill(99), // pitch EG
  31, // algorithm
  7, // feedback
  1, // oscillator key sync
  99, // LFO speed
  99, // LFO delay
  99, // LFO pitch mod depth
  99, // LFO amp mod depth
  1, // LFO sync
  5, // LFO wave
  7, // pitch mod sensitivity
  48, // transpose
  ...Array<number>(10).fill(127), // name
]

/** The masked two's complement of the data bytes' sum: data plus checksum sum to 0 mod 128. */
export function dx7Checksum(data: ArrayLike<number>): number {
  let sum = 0
  for (let i = 0; i < data.length; i++) sum += data[i]
  return -sum & 0x7f
}

/** Every number in a voice fits a byte, so `encodeDx7`'s Uint8Array can't wrap it into range. */
function assertBytes(value: unknown) {
  if (typeof value === 'number') assertRange(value, 0xff)
  else if (typeof value === 'object' && value !== null) Object.values(value).forEach(assertBytes)
}

/** A voice as its 155 dumped VCED bytes, every parameter checked against the data sheet. */
function vced(voice: Dx7Voice): Uint8Array {
  assertBytes(voice)
  if (voice.operators.length !== 6) throw new SysexError('out-of-range')
  const bytes = encodeDx7(voice).subarray(0, VCED_BYTES)
  bytes.forEach((b, i) => assertRange(b, VCED_MAX[i]))
  return bytes
}

function fromVced(data: ArrayLike<number>): Dx7Voice {
  const bytes = new Uint8Array(VCED_BYTES + 1)
  bytes.set(Array.from(data))
  bytes[VCED_BYTES] = ALL_OPERATORS_ON
  return decodeDx7(bytes)
}

function readFrame(
  bytes: ArrayLike<number>,
  header: readonly number[],
  dataBytes: number,
): { data: Uint8Array; channel: number } {
  const length = HEADER_BYTES + dataBytes + 2
  if (bytes.length !== length) throw new SysexError('length')
  const channelByte = bytes[CHANNEL_AT]
  const headerMatches = header.every((b, i) =>
    i === CHANNEL_AT ? channelByte <= 15 : bytes[i] === b,
  )
  if (!headerMatches || bytes[length - 1] !== EOX) throw new SysexError('header')
  const data = Uint8Array.from({ length: dataBytes }, (_, i) => bytes[HEADER_BYTES + i])
  if (data.some((b) => b > 0x7f)) throw new SysexError('out-of-range')
  if (dx7Checksum(data) !== bytes[length - 2]) throw new SysexError('checksum')
  return { data, channel: channelByte }
}

function writeFrame(header: readonly number[], data: Uint8Array, channel: number): Uint8Array {
  assertRange(channel, 15)
  const bytes = new Uint8Array(HEADER_BYTES + data.length + 2)
  bytes.set(header)
  bytes[CHANNEL_AT] = channel
  bytes.set(data, HEADER_BYTES)
  bytes[bytes.length - 2] = dx7Checksum(data)
  bytes[bytes.length - 1] = EOX
  return bytes
}

export interface Dx7VoiceSysex {
  readonly voice: Dx7Voice
  /** MIDI channel, 0–15. */
  readonly channel: number
}

/** A DX7 single-voice dump (VCED), 163 bytes. A DX7 loads it into its edit buffer. */
export function encodeDx7VoiceSysex(voice: Dx7Voice, channel = 0): Uint8Array {
  return writeFrame(DX7_VOICE_HEADER, vced(voice), channel)
}

/** Reads a DX7 single-voice dump. All six operators come back switched on. */
export function decodeDx7VoiceSysex(bytes: ArrayLike<number>): Dx7VoiceSysex {
  const { data, channel } = readFrame(bytes, DX7_VOICE_HEADER, VCED_BYTES)
  return { voice: fromVced(data), channel }
}

/**
 * Packs a voice into its 128 VMEM bytes. Operator 6 comes first, 17 bytes each, with these bytes
 * sharing bit fields (bit 0 lowest):
 *
 * - 11: right curve bits 2–3, left curve 0–1
 * - 12: detune bits 3–6, rate scaling 0–2
 * - 13: key velocity sensitivity bits 2–4, amp mod sensitivity 0–1
 * - 15: coarse bits 1–5, mode bit 0
 *
 * then from byte 102: pitch EG ×8, algorithm (110), oscillator key sync bit 3 and feedback 0–2
 * (111), LFO speed, delay, pitch and amp mod depth (112–115), pitch mod sensitivity bits 4–6, wave
 * 1–3 and LFO sync bit 0 (116), transpose (117), name ×10 (118–127).
 */
export function packDx7Voice(voice: Dx7Voice): Uint8Array {
  const u = vced(voice)
  const packed = new Uint8Array(VMEM_BYTES)
  for (let op = 0; op < 6; op++) {
    const v = op * OP_VCED
    const p = op * OP_VMEM
    packed.set(u.subarray(v, v + 11), p)
    packed[p + 11] = u[v + 11] | (u[v + 12] << 2)
    packed[p + 12] = u[v + 13] | (u[v + 20] << 3)
    packed[p + 13] = u[v + 14] | (u[v + 15] << 2)
    packed[p + 14] = u[v + 16]
    packed[p + 15] = u[v + 17] | (u[v + 18] << 1)
    packed[p + 16] = u[v + 19]
  }
  const g = (offset: number) => u[GLOBAL_VCED + offset]
  packed.set(u.subarray(GLOBAL_VCED, GLOBAL_VCED + 8), GLOBAL_VMEM)
  packed.set(
    [
      g(8),
      g(9) | (g(10) << 3),
      g(11),
      g(12),
      g(13),
      g(14),
      g(15) | (g(16) << 1) | (g(17) << 4),
      g(18),
      ...u.subarray(GLOBAL_VCED + 19, GLOBAL_VCED + 29),
    ],
    GLOBAL_VMEM + 8,
  )
  return packed
}

/**
 * Unpacks 128 VMEM bytes. Unused high bits are ignored, as the data sheet calls them "don't care"
 * and real cartridges leave junk in them; values beyond a parameter's range pass through.
 */
export function unpackDx7Voice(packed: ArrayLike<number>): Dx7Voice {
  if (packed.length !== VMEM_BYTES) throw new SysexError('length')
  const u = new Uint8Array(VCED_BYTES)
  const b = (i: number) => packed[i] & 0x7f
  for (let op = 0; op < 6; op++) {
    const v = op * OP_VCED
    const p = op * OP_VMEM
    for (let i = 0; i < 11; i++) u[v + i] = b(p + i)
    u[v + 11] = b(p + 11) & 3
    u[v + 12] = (b(p + 11) >> 2) & 3
    u[v + 13] = b(p + 12) & 7
    u[v + 20] = (b(p + 12) >> 3) & 0xf
    u[v + 14] = b(p + 13) & 3
    u[v + 15] = (b(p + 13) >> 2) & 7
    u[v + 16] = b(p + 14)
    u[v + 17] = b(p + 15) & 1
    u[v + 18] = (b(p + 15) >> 1) & 0x1f
    u[v + 19] = b(p + 16)
  }
  const at = (offset: number) => b(GLOBAL_VMEM + offset)
  for (let i = 0; i < 8; i++) u[GLOBAL_VCED + i] = at(i)
  u.set(
    [
      at(8) & 0x1f,
      at(9) & 7,
      (at(9) >> 3) & 1,
      at(10),
      at(11),
      at(12),
      at(13),
      at(14) & 1,
      (at(14) >> 1) & 7,
      (at(14) >> 4) & 7,
      at(15),
      ...Array.from({ length: 10 }, (_, i) => at(16 + i)),
    ],
    GLOBAL_VCED + 8,
  )
  return fromVced(u)
}

export interface Dx7BankSysex {
  readonly voices: readonly Dx7Voice[]
  /** MIDI channel, 0–15. */
  readonly channel: number
}

/** A DX7 32-voice bulk dump (VMEM), 4104 bytes: the cartridge file Dexed and others load. */
export function encodeDx7BankSysex(voices: readonly Dx7Voice[], channel = 0): Uint8Array {
  if (voices.length !== BANK_VOICES) throw new SysexError('length')
  const data = new Uint8Array(BANK_DATA)
  voices.forEach((voice, i) => data.set(packDx7Voice(voice), i * VMEM_BYTES))
  return writeFrame(DX7_BANK_HEADER, data, channel)
}

/** Reads a DX7 32-voice bulk dump. */
export function decodeDx7BankSysex(bytes: ArrayLike<number>): Dx7BankSysex {
  const { data, channel } = readFrame(bytes, DX7_BANK_HEADER, BANK_DATA)
  const voices = Array.from({ length: BANK_VOICES }, (_, i) =>
    unpackDx7Voice(data.subarray(i * VMEM_BYTES, (i + 1) * VMEM_BYTES)),
  )
  return { voices, channel }
}

/** The 128 DX7 factory voices (patches 128–255) make four 32-voice banks. */
export const DX7_FACTORY_BANKS = 4

/** The voices of DX7 factory bank 1–4: bank 1 is patches 128–159, bank 4 is 224–255. */
export function dx7FactoryBank(bank: number): Dx7Voice[] {
  if (!Number.isInteger(bank) || bank < 1 || bank > DX7_FACTORY_BANKS) {
    throw new RangeError(`DX7 factory bank ${bank} is not 1–${DX7_FACTORY_BANKS}`)
  }
  const first = 128 + (bank - 1) * BANK_VOICES
  return Array.from({ length: BANK_VOICES }, (_, i) => dx7FactoryVoice(first + i))
}
