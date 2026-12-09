/**
 * Whether the MD-7 can play a WAV, from the two device parsers a file must pass (ref 06 §4).
 */
import type { IssueCode } from '@/lib/card/types'
import { WAV_FORMAT, type WavInfo } from '@/lib/wav/types'

export interface Md7Playability {
  /** Both parsers accept the file, so it plays. */
  ok: boolean
  /** `wav.*` codes for every rule the file breaks, in the order WP1's validation lists them. */
  reasons: IssueCode[]
  /**
   * Board C's probe (`wav_parse_stream`) accepts the file, so the device lets it be assigned to a
   * slot and draws its waveform. When this is true but `ok` is false the file looks valid on the
   * device but plays silent, as extensible headers do.
   */
  probeAccepts: boolean
}

/**
 * Board C's `wav_parse_stream` (ref 06 §4): 16-bit, at least one channel, non-empty data. It does
 * not check the format tag, but it stops at the `data` chunk, so a `fmt ` chunk after it is never
 * read and the file fails (confirmed against the firmware by the conformance harness).
 */
const probeAccepts = (info: WavInfo) =>
  info.fmtBeforeData && info.bitsPerSample === 16 && info.channels >= 1 && info.dataBytes > 0

/**
 * Checks a parsed header against both device parsers: Board C's probe and AMY's
 * `wave_parse_header` (tag 1, 16-bit, 1–2 channels, rate > 0, `fmt ` before `data`), ref 06 §4.
 *
 * A zero sample rate has no `wav.*` code of its own yet, so it is reported as `wav.unreadable`.
 */
export function md7Playable(info: WavInfo): Md7Playability {
  const reasons: IssueCode[] = []
  // AMY reads the format tag from the header itself, so an extensible header fails even when its
  // sub-format is PCM. Sound engine `main` plays 16-bit PCM extensible since #2, but no released
  // firmware is known to, so this stays an error (STRICTER_THAN_FIRMWARE in conformance).
  if (info.extensible) reasons.push('wav.extensible')
  if (info.formatTag !== WAV_FORMAT.pcm) reasons.push('wav.not-pcm')
  if (info.bitsPerSample !== 16) reasons.push('wav.not-16-bit')
  if (info.channels !== 1 && info.channels !== 2) reasons.push('wav.channels')
  if (!info.fmtBeforeData) reasons.push('wav.fmt-after-data')
  if (info.dataBytes === 0 || info.frames === 0) reasons.push('wav.no-data')
  if (info.sampleRate <= 0) reasons.push('wav.unreadable')
  return { ok: reasons.length === 0, reasons, probeAccepts: probeAccepts(info) }
}
