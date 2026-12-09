/**
 * How a one-shot sounds, as a few numbers (docs/plan/tagging.md §5.1): enough to tell a kick from
 * a hat, and to order samples by how alike they sound. Reads the first half second, or the whole
 * sample if shorter, with the FFT of onset detection. Its bands are spaced evenly in log
 * frequency, as onset detection's are, but fixed in hertz rather than in bins, so one sound at
 * two sample rates measures alike.
 */
import { fft } from '@/lib/wav/fft'
import { mixToMono } from '@/lib/wav/dsp'

export interface SoundFeatures {
  /** Spectral centroid, Hz: high for hats and cymbals, low for kicks and toms. */
  centroid: number
  /** Spectral flatness, 0–1: near 1 for noise (hats, snares, claps), near 0 for a tone. */
  flatness: number
  /** Share of the energy below 150 Hz, 0–1: high for kicks and bass. */
  low: number
  /** Seconds from the first sound to the loudest moment: short for hits, long for swells. */
  attack: number
  /** Seconds from the loudest moment until the sound stays 20 dB down: tells closed hats from open. */
  decay: number
  /** Separate hits in the first 40 ms: a clap is several. */
  hits: number
  /** Share of the energy in each band (`BAND_EDGES`), summing to 1: the overall shape. */
  bands: number[]
}

/** The part of a sample that is measured. */
export const FEATURE_SECONDS = 0.5
const WINDOW = 1_024
const HOP = 512
/** Spectral measures stop here: a 32 kHz sample holds nothing above 16 kHz. */
const TOP_HZ = 16_000
/** 20 bands spaced evenly in log frequency from 40 Hz to `TOP_HZ`, in hertz. */
const BAND_EDGES = Array.from({ length: 21 }, (_, index) => 40 * (TOP_HZ / 40) ** (index / 20))
const LOW_HZ = 150
/** Quieter than this at its loudest is silence. */
const SILENCE = 1e-4
/** Envelope blocks are a millisecond. */
const BLOCK_SECONDS = 0.001
const HIT_SECONDS = 0.04
/** Hits are counted on a 4 ms window, which smooths the beating of a cowbell's two tones. */
const HIT_WINDOW_MS = 4

const hann = Float64Array.from(
  { length: WINDOW },
  (_, index) => 0.5 - 0.5 * Math.cos((2 * Math.PI * index) / WINDOW),
)

/** The power spectrum summed over every window of `mono`, so loud windows count for more. */
function powerSpectrum(mono: Float32Array): Float64Array {
  const power = new Float64Array(WINDOW / 2 + 1)
  const re = new Float64Array(WINDOW)
  const im = new Float64Array(WINDOW)
  for (let from = 0; from < mono.length; from += HOP) {
    for (let index = 0; index < WINDOW; index++) {
      const frame = from + index
      re[index] = frame < mono.length ? mono[frame] * hann[index] : 0
      im[index] = 0
    }
    fft(re, im)
    for (let bin = 0; bin <= WINDOW / 2; bin++) power[bin] += re[bin] ** 2 + im[bin] ** 2
  }
  return power
}

/**
 * RMS level each millisecond over a window of `windowMs`. With `edges`, of the audio's first
 * difference, which all but removes low tones (a kick's ripple) and keeps each hit's broadband start.
 */
function envelope(
  mono: Float32Array,
  sampleRate: number,
  windowMs = 1,
  edges = false,
): Float64Array {
  const block = Math.max(1, Math.round(sampleRate * BLOCK_SECONDS))
  const width = block * windowMs
  const at = (frame: number) => (edges ? mono[frame] - (mono[frame - 1] ?? 0) : mono[frame])
  const levels = new Float64Array(Math.ceil(mono.length / block))
  for (let index = 0; index < levels.length; index++) {
    let sum = 0
    const end = Math.min(mono.length, index * block + width)
    for (let frame = index * block; frame < end; frame++) sum += at(frame) ** 2
    levels[index] = Math.sqrt(sum / (end - index * block))
  }
  return levels
}

/**
 * How many hits start in the first `HIT_SECONDS` after block `start`: each one after the first is a
 * rise to at least a third of the loudest level after the level fell to under half of the hit
 * before.
 */
function countHits(levels: Float64Array, start: number): number {
  let loudest = 0
  for (const level of levels) loudest = Math.max(loudest, level)
  let hits = 1
  let top = levels[start]
  let valley = Infinity
  const end = Math.min(levels.length, start + Math.round(HIT_SECONDS / BLOCK_SECONDS))
  for (let index = start + 1; index < end; index++) {
    const level = levels[index]
    if (valley === Infinity) {
      if (level >= top) top = level
      else if (level < top / 2) valley = level
    } else if (level < valley) {
      valley = level
    } else if (level > valley * 2 && level >= loudest / 3) {
      hits++
      top = level
      valley = Infinity
    }
  }
  return hits
}

/**
 * Measures `channels` (planar, full scale ±1). Null when there's nothing to measure: no frames, or
 * silence.
 */
export function soundFeatures(
  channels: readonly Float32Array[],
  sampleRate: number,
): SoundFeatures | null {
  if (channels.length === 0 || sampleRate <= 0) return null
  const all = mixToMono(channels)
  const mono = all.subarray(0, Math.min(all.length, Math.round(FEATURE_SECONDS * sampleRate)))
  if (mono.length === 0) return null

  const levels = envelope(mono, sampleRate)
  let loudest = 0
  let peakAt = 0
  levels.forEach((level, index) => {
    if (level > loudest) {
      loudest = level
      peakAt = index
    }
  })
  if (loudest < SILENCE) return null

  const power = powerSpectrum(mono)
  let total = 0
  let weighted = 0
  let low = 0
  let logSum = 0
  const binHz = sampleRate / WINDOW
  // Up to the top band's edge only, so a sample at a higher rate doesn't measure differently for
  // what it holds above anything a lower rate can.
  const bins = Math.min(WINDOW / 2, Math.floor(TOP_HZ / binHz))
  for (let bin = 1; bin <= bins; bin++) {
    total += power[bin]
    weighted += power[bin] * bin * binHz
    if (bin * binHz < LOW_HZ) low += power[bin]
    logSum += Math.log(power[bin] + 1e-20)
  }
  const banded = BAND_EDGES.slice(1).map((to, index) => {
    const from = BAND_EDGES[index]
    let sum = 0
    for (let bin = Math.ceil(from / binHz); bin * binHz < to && bin <= bins; bin++) {
      sum += power[bin]
    }
    return sum
  })
  const bandTotal = banded.reduce((sum, band) => sum + band, 0) || 1
  const bands = banded.map((band) => band / bandTotal)

  const start = levels.findIndex((level) => level >= loudest / 10)
  let end = peakAt
  for (let index = levels.length - 1; index > peakAt; index--) {
    if (levels[index] >= loudest / 10) {
      end = index
      break
    }
  }
  return {
    centroid: weighted / total,
    flatness: Math.min(1, Math.exp(logSum / bins) / (total / bins)),
    low: low / total,
    attack: (peakAt - start) * BLOCK_SECONDS,
    decay: (end - peakAt + 1) * BLOCK_SECONDS,
    hits: countHits(envelope(mono, sampleRate, HIT_WINDOW_MS, true), start),
    bands,
  }
}
