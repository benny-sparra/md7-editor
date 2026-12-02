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
