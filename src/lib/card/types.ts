/**
 * Shared types and firmware limits for the MD-7 SD card.
 *
 * Owned by WP0 (see docs/plan/architecture.md §5). Other packages build against these and propose
 * changes in their pull requests rather than editing them, with one exception: WP1 may add codes
 * to `IssueCode`.
 *
 * Firmware facts are from docs/reference/06-board-c-storage-sd-nvs.md ("ref 06").
 */

/** A user sample slot number, 258..359 (ref 06 §5). */
export type SlotNumber = number

export const SLOT_MIN = 258
export const SLOT_MAX = 359
export const SLOT_COUNT = SLOT_MAX - SLOT_MIN + 1

/** Kit value meaning "no slot on this key" (0xFFFF, ref 06 §6). */
export const KIT_EMPTY = 65535

/** Kit keys: index 0 = C4 (MIDI note 60) … 12 = C5 (MIDI note 72). */
export const KIT_KEYS = 13
export const KIT_FIRST_NOTE = 60

/** Card paths the firmware reads or writes (ref 06 §3). */
export const MANIFEST_PATH = 'load_info.json'
export const MANIFEST_TMP_PATH = 'load_info.json.tmp'

/** Firmware limits (ref 06 §3, §4, §6). */
export const LIMITS = {
  /** A larger manifest is ignored and the device boots with no slots. */
  manifestMaxBytes: 65_536,
  /** Longest relative path the device can load (`strlen < 96`). */
  pathMaxChars: 95,
  /** The manifest truncates `file` to this many characters. */
  fileFieldMaxChars: 120,
  /** Device folder listings stop after this many visible entries. */
  folderMaxEntries: 32,
  /** Slot names are shown on the device cut to this many characters. */
  nameDisplayChars: 20,
  /** Longest trimmed sample the 8-voice patch sampler can hold. */
  patchSamplerMaxFrames: 524_288,
  /** Tuning range the device UI allows (`base_note` 36..84, `fine_cents` −100..100). */
  tuneSemitones: 24,
  tuneCents: 100,
} as const

export type PitchMode = 'original' | 'key-track'

export interface SlotPitch {
  /** Stored only: playback ignores it (ref 06 §6). */
  mode: PitchMode
  /** Acts as a transpose: 60 = native speed, 72 = an octave up (ref 06 §6). */
  base_note: number
  fine_cents: number
}

/** One `slots[]` record in `load_info.json`, fields in the firmware's write order. */
export interface SlotRecord {
  slot: SlotNumber
  /** Path relative to the card root, `/`-separated. */
  file: string
  /** Trim start, frame index at the file's native rate. */
  start: number
  /** Trim end, exclusive. 0 means end of file. */
  end: number
  /** The firmware trusts these format fields and does not re-measure them at boot. */
  sample_rate_hz: number
  channels: number
  frames: number
  duration_ms: number
  pitch: SlotPitch
}

/** `load_info.json` as the firmware writes it (version 3, ref 06 §6). */
export interface LoadInfo {
  version: 3
  trim_unit: 'frames'
  /** Exactly `KIT_KEYS` entries, each a slot number or `KIT_EMPTY`. */
  kit: number[]
  /** Sorted by slot number. */
  slots: SlotRecord[]
}

export type Severity = 'error' | 'warning' | 'info'

/**
 * Validation and parse findings. Library code returns these codes and the UI translates them, so
 * `src/lib/` never contains user-facing sentences.
 */
export type IssueCode =
  // Manifest file
  | 'manifest.invalid-json'
  | 'manifest.too-large'
  | 'manifest.tmp-present'
  | 'manifest.field-defaulted'
  | 'manifest.trailing-text'
  | 'manifest.duplicate-key'
  | 'manifest.non-standard-json'
  // Slots
  | 'slot.out-of-range'
  | 'slot.duplicate'
  | 'slot.invalid-record'
  | 'slot.file-missing'
  | 'slot.file-truncated'
  | 'slot.file-empty'
  | 'slot.value-out-of-range'
  | 'slot.format-missing'
  | 'slot.format-mismatch'
  | 'slot.pitch-mode-unknown'
  | 'slot.too-long-for-patch-sampler'
  // Kit
  | 'kit.wrong-length'
  | 'kit.invalid-entry'
  | 'kit.unknown-slot'
  // Paths and names
  | 'path.invalid'
  | 'path.too-long'
  | 'name.non-ascii'
  | 'name.prefix-clash'
  | 'folder.over-limit'
  // WAV files
  | 'wav.unreadable'
  | 'wav.not-pcm'
  | 'wav.extensible'
  | 'wav.not-16-bit'
  | 'wav.channels'
  | 'wav.fmt-after-data'
  | 'wav.no-data'
  // Trim
  | 'trim.start-after-end'
  | 'trim.end-past-frames'
  // Other files
  | 'mic-take.may-be-corrupt'

export interface Issue {
  code: IssueCode
  severity: Severity
  /** Card-relative path the issue is about, if any. */
  path?: string
  slot?: SlotNumber
  /** Values for the UI's message, such as `{ limit: 95, actual: 112 }`. */
  data?: Record<string, number | string>
}
