/**
 * What WAV parsing reports to the rest of the app. Owned by WP0; WP3 implements the parser.
 * Device rules are in docs/reference/06-board-c-storage-sd-nvs.md §4.
 */

/** RIFF `fmt ` format tags the app distinguishes. */
export const WAV_FORMAT = {
  pcm: 0x0001,
  float: 0x0003,
  extensible: 0xfffe,
} as const

export interface WavInfo {
  /**
   * The effective format tag. For `WAVE_FORMAT_EXTENSIBLE` files this is the tag inside the
   * sub-format GUID (so a 16-bit PCM extensible file reports 1), and `extensible` is true.
   */
  formatTag: number
  /** The header used `WAVE_FORMAT_EXTENSIBLE`. The device's slot probe accepts these files, but
   * they play silent (ref 06 §4). */
  extensible: boolean
  bitsPerSample: number
  channels: number
  sampleRate: number
  /** Whole-file frame count: `dataBytes / (channels × bitsPerSample / 8)`. */
  frames: number
  /** Byte offset of the first sample in the file. */
  dataOffset: number
  dataBytes: number
  /** The AMY loader needs `fmt ` before `data`. */
  fmtBeforeData: boolean
}

/** A key: `tonic` is 0 for C up to 11 for B. `minor` is absent when only the note is known. */
export interface MusicalKey {
  tonic: number
  minor?: boolean
}

/** What is known of a sample's tempo and key (docs/plan/import-metadata.md §4). */
export interface SampleMusic {
  /** Beats a minute, within `BPM_RANGE`. */
  bpm?: number
  key?: MusicalKey
  /** What the file says it is. It decides the one-shot and loop facets over the length. */
  oneShot?: boolean
}

/** Tempos outside this are taken as damage, not music. */
export const BPM_RANGE = { min: 20, max: 300 } as const

/** Frames `[start, end)` of a sample. Unlike a slot's trim, `end` is never 0 for "end of file". */
export interface FrameRange {
  start: number
  end: number
}

/**
 * One destructive edit to a sample's audio (docs/plan/sample-editing.md §3). Operations with an
 * optional range act on the whole file without one. Ranges are in the frames of the audio the
 * edit is applied to, after the edits before it.
 */
export type EditOp =
  | { kind: 'crop'; range: FrameRange }
  | { kind: 'delete'; range: FrameRange }
  | { kind: 'silence'; range: FrameRange }
  | { kind: 'gain'; range?: FrameRange; db: number }
  | { kind: 'normalise'; range?: FrameRange; peakDb: number }
  | { kind: 'fade'; range: FrameRange; direction: 'in' | 'out'; curve: 'linear' | 'equal-power' }
  | { kind: 'reverse'; range?: FrameRange }
  | { kind: 'dc' }
  | { kind: 'mono' }
