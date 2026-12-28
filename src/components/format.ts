/** Number formatting shared by the screens. */
import type { TFunction } from 'i18next'

export function formatNumber(value: number, locale: string, fractionDigits = 0): string {
  return new Intl.NumberFormat(locale, {
    minimumFractionDigits: fractionDigits,
    maximumFractionDigits: fractionDigits,
  }).format(value)
}

/** Milliseconds for `frames` at `rate`, whole numbers. */
export function framesToMs(frames: number, rate: number): number {
  return rate > 0 ? Math.floor((frames * 1000) / rate) : 0
}

/** `frames` at `rate` as seconds, such as "0.30 s". */
export function formatSeconds(t: TFunction, frames: number, rate: number, locale: string): string {
  const seconds = rate > 0 ? frames / rate : 0
  return t('units.seconds', { value: formatNumber(seconds, locale, seconds < 10 ? 2 : 1) })
}

/** `48 kHz · stereo` style summary of a WAV's format. */
export function formatRate(t: TFunction, rate: number, channels: number, locale: string): string {
  return t('units.rateChannels', {
    rate: formatNumber(rate / 1000, locale, rate % 1000 === 0 ? 0 : 1),
    channels: channels === 1 ? t('units.mono') : channels === 2 ? t('units.stereo') : channels,
  })
}

export function formatBytes(t: TFunction, bytes: number, locale: string): string {
  if (bytes >= 1024 ** 3)
    return t('units.gb', { value: formatNumber(bytes / 1024 ** 3, locale, 1) })
  if (bytes >= 1024 ** 2)
    return t('units.mb', { value: formatNumber(bytes / 1024 ** 2, locale, 1) })
  return t('units.kb', { value: formatNumber(Math.ceil(bytes / 1024), locale) })
}

/** A tempo such as "120 BPM", with decimals only when it has them. */
export const formatBpm = (t: TFunction, bpm: number, locale: string): string =>
  t('units.bpm', { value: new Intl.NumberFormat(locale, { maximumFractionDigits: 2 }).format(bpm) })
