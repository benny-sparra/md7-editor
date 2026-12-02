/**
 * Every `makeWav` variant, with what `readWavInfo` and `md7Playable` should report for it. Shared
 * by the WAV tests.
 */
import type { IssueCode } from '@/lib/card/types'
import type { WavInfo } from '@/lib/wav/types'
import type { WavFixtureOptions } from '@/test/fixtures/wav'

export interface WavVariant {
  name: string
  options: WavFixtureOptions
  /** Fields `readWavInfo` must report, beyond the defaults below. */
  info: Partial<WavInfo>
  reasons: IssueCode[]
  probeAccepts: boolean
}

/** What a default `makeWav()` reads as: 480 frames of 16-bit mono PCM at 48 kHz. */
export const DEFAULT_INFO: WavInfo = {
  formatTag: 1,
  extensible: false,
  bitsPerSample: 16,
  channels: 1,
  sampleRate: 48_000,
  frames: 480,
  dataOffset: 44,
  dataBytes: 960,
  fmtBeforeData: true,
}

export const WAV_VARIANTS: WavVariant[] = [
  { name: 'canonical mono', options: {}, info: {}, reasons: [], probeAccepts: true },
  {
    name: 'canonical stereo',
    options: { channels: 2 },
    info: { channels: 2, dataBytes: 1920 },
    reasons: [],
    probeAccepts: true,
  },
  {
    name: '44.1 kHz',
    options: { sampleRate: 44_100 },
    info: { sampleRate: 44_100 },
    reasons: [],
    probeAccepts: true,
  },
  {
    name: 'silence',
    options: { frequency: 0 },
    info: {},
    reasons: [],
    probeAccepts: true,
  },
  {
    name: '8-bit',
    options: { bitsPerSample: 8 },
    info: { bitsPerSample: 8, dataBytes: 480 },
    reasons: ['wav.not-16-bit'],
    probeAccepts: false,
  },
  {
    name: '24-bit',
    options: { bitsPerSample: 24 },
    info: { bitsPerSample: 24, dataBytes: 1440 },
    reasons: ['wav.not-16-bit'],
    probeAccepts: false,
  },
  {
    name: '24-bit stereo, odd frame count',
    options: { bitsPerSample: 24, channels: 2, frames: 3 },
    info: { bitsPerSample: 24, channels: 2, frames: 3, dataBytes: 18 },
    reasons: ['wav.not-16-bit'],
    probeAccepts: false,
  },
  {
    name: '24-bit mono, odd data size',
    options: { bitsPerSample: 24, frames: 3 },
    info: { bitsPerSample: 24, frames: 3, dataBytes: 9 },
    reasons: ['wav.not-16-bit'],
    probeAccepts: false,
  },
  {
    name: '32-bit integer',
    options: { bitsPerSample: 32 },
    info: { bitsPerSample: 32, dataBytes: 1920 },
    reasons: ['wav.not-16-bit'],
    probeAccepts: false,
  },
  {
    name: '32-bit float',
    options: { formatTag: 3, bitsPerSample: 32 },
    info: { formatTag: 3, bitsPerSample: 32, dataBytes: 1920, dataOffset: 46 },
    reasons: ['wav.not-pcm', 'wav.not-16-bit'],
    probeAccepts: false,
  },
  {
    name: 'extensible 16-bit PCM',
    options: { extensible: true },
    info: { extensible: true, dataOffset: 68 },
    reasons: ['wav.extensible'],
    probeAccepts: true,
  },
  {
    name: 'extensible 16-bit PCM stereo',
    options: { extensible: true, channels: 2 },
    info: { extensible: true, channels: 2, dataBytes: 1920, dataOffset: 68 },
    reasons: ['wav.extensible'],
    probeAccepts: true,
  },
  {
    name: 'extensible 24-bit PCM',
    options: { extensible: true, bitsPerSample: 24 },
    info: { extensible: true, bitsPerSample: 24, dataBytes: 1440, dataOffset: 68 },
    reasons: ['wav.extensible', 'wav.not-16-bit'],
    probeAccepts: false,
  },
  {
    name: 'extensible float',
    options: { extensible: true, formatTag: 3, bitsPerSample: 32 },
    info: { extensible: true, formatTag: 3, bitsPerSample: 32, dataBytes: 1920, dataOffset: 68 },
    reasons: ['wav.extensible', 'wav.not-pcm', 'wav.not-16-bit'],
    probeAccepts: false,
  },
  {
    name: 'three channels',
    options: { channels: 3 },
    info: { channels: 3, dataBytes: 2880 },
    reasons: ['wav.channels'],
    probeAccepts: true,
  },
  {
    name: 'fmt after data',
    options: { fmtAfterData: true },
    info: { fmtBeforeData: false, dataOffset: 20 },
    reasons: ['wav.fmt-after-data'],
    probeAccepts: false,
  },
  {
    name: 'odd-sized chunk before data',
    options: { oddChunk: true },
    info: { dataOffset: 58 },
    reasons: [],
    probeAccepts: true,
  },
  {
    name: 'odd-sized chunk and fmt after data',
    options: { oddChunk: true, fmtAfterData: true },
    info: { fmtBeforeData: false, dataOffset: 34 },
    reasons: ['wav.fmt-after-data'],
    probeAccepts: false,
  },
  {
    name: 'empty data',
    options: { emptyData: true },
    info: { frames: 0, dataBytes: 0 },
    reasons: ['wav.no-data'],
    probeAccepts: false,
  },
]
