/**
 * Finding the hits in a loop (docs/plan/loop-slicing.md §4): log spectral flux, a moving-median
 * threshold and a shortest slice, run once per loop; then a sensitivity filter that is cheap
 * enough to run on every move of the slider.
 */
import { fft } from '@/lib/wav/fft'
import { mixToMono } from '@/lib/wav/dsp'

/** One hit: where its attack starts, and how far it stands out from what's around it. */
export interface Onset {
  frame: number
  /** 0–1: the rise of the hit's spectral flux above the local median, on the loop's own scale. */
  salience: number
}

const WINDOW = 1_024
const HOP = 256
/** Log compression of magnitudes: `log(1 + γ|X|)`. */
const GAMMA = 1_000
/** Log-spaced frequency bands the flux is summed over. */
const BAND_COUNT = 24
/** The moving median spans this many hops either side (about ±64 ms at 48 kHz). */
const MEDIAN_HOPS = 12
/** A candidate is the largest flux within this many hops either side. */
const PEAK_HOPS = 3
/** Below this salience a peak is noise, at any sensitivity. */
const SALIENCE_FLOOR = 0.045
/** The shortest piece: hits closer than this are one hit (MPC's Min Time). */
export const MIN_SLICE_SECONDS = 0.05

/** Energy blocks used to place a hit on its attack. */
const BLOCK = 32
/** A block rises when it is louder than every block in this many before it, which spans a low
 * tone's whole cycle so the tail of a kick doesn't count as a rise. */
const LOOKBACK_BLOCKS = 24
/** How far back from the steepest rise the attack may start, in blocks (about 21 ms at 48 kHz),
 * which covers a shaker's slow swell. Less than the shortest slice, so it never reaches the hit
 * before. */
const LAG_BLOCKS = 32

const hann = Float64Array.from(
  { length: WINDOW },
  (_, index) => 0.5 - 0.5 * Math.cos((2 * Math.PI * index) / WINDOW),
)

/**
 * Bin ranges of bands spaced evenly in log frequency, so a kick's few low bins weigh as much as a
 * hat's many high ones. Each band is `[from, to)` in bins; the lowest bands are single bins.
 */
const BANDS = (() => {
  const edges = new Set<number>()
  for (let index = 0; index <= BAND_COUNT; index++) {
    edges.add(Math.round(2 ** ((Math.log2(WINDOW / 2) * index) / BAND_COUNT)))
  }
  const sorted = [...edges].sort((a, b) => a - b)
  return sorted.slice(1).map((to, index) => [sorted[index], to] as const)
})()

/**
 * Log spectral flux per hop over log-spaced bands, the hop's window centred on frame
 * `hop × HOP`: how much each band's level rises from the hop before, counting only rises.
 */
function spectralFlux(mono: Float32Array): Float64Array {
  const hops = Math.ceil(mono.length / HOP)
  const flux = new Float64Array(hops)
  let previous = new Float64Array(BANDS.length)
  let current = new Float64Array(BANDS.length)
  const re = new Float64Array(WINDOW)
  const im = new Float64Array(WINDOW)
  for (let hop = 0; hop < hops; hop++) {
    // Silence before the start, so a loop that opens on a hit has a hit at 0. At the end the
    // window stops at the last frame instead, since cutting a held sound off would look like a
    // broadband hit.
    const from = Math.min(hop * HOP - WINDOW / 2, Math.max(mono.length - WINDOW, -WINDOW / 2))
    for (let index = 0; index < WINDOW; index++) {
      const frame = from + index
      re[index] = frame >= 0 && frame < mono.length ? mono[frame] * hann[index] : 0
      im[index] = 0
    }
    fft(re, im)
    let sum = 0
    for (let band = 0; band < BANDS.length; band++) {
      const [low, high] = BANDS[band]
      let magnitude = 0
      for (let bin = low; bin < high; bin++) magnitude += Math.hypot(re[bin], im[bin])
      current[band] = Math.log1p((GAMMA * magnitude) / (high - low))
    }
    for (let band = 0; band < BANDS.length; band++) {
      // Against the loudest neighbouring band of the hop before, so a falling kick or a glide
      // moving into the next band isn't a new hit (SuperFlux's maximum filter).
      const before = Math.max(
        previous[band],
        previous[Math.max(band - 1, 0)],
        previous[Math.min(band + 1, BANDS.length - 1)],
      )
      const rise = current[band] - before
      if (rise > 0) sum += rise
    }
    flux[hop] = sum
    ;[previous, current] = [current, previous]
  }
  return flux
}

function movingMedian(values: Float64Array, radius: number): Float64Array {
  const result = new Float64Array(values.length)
  const window: number[] = []
  for (let index = 0; index < values.length; index++) {
    window.length = 0
    const from = Math.max(0, index - radius)
    const to = Math.min(values.length - 1, index + radius)
    for (let other = from; other <= to; other++) window.push(values[other])
    window.sort((a, b) => a - b)
    result[index] = window[(window.length - 1) >> 1]
  }
  return result
}

/**
 * The first frame of the attack near `centre`. Energy is measured on the first difference of the
 * audio, which all but removes a low tone (a kick's tail) while keeping the broadband start of a
 * hit. The steepest rise above every block shortly before it is the hit; the attack starts at the
 * first block, walking back, that stands above what came before.
 */
function attackStart(mono: Float32Array, centre: number): number {
  const from = Math.max(0, Math.floor((centre - WINDOW / 2) / BLOCK))
  const to = Math.min(Math.ceil(mono.length / BLOCK), Math.ceil((centre + WINDOW) / BLOCK))
  const first = Math.max(0, from - LOOKBACK_BLOCKS - LAG_BLOCKS)
  const energies = new Float64Array(to - first)
  for (let block = first; block < to; block++) {
    let sum = 0
    const end = Math.min(mono.length, (block + 1) * BLOCK)
    for (let frame = Math.max(block * BLOCK, 1); frame < end; frame++) {
      const step = mono[frame] - mono[frame - 1]
      sum += step * step
    }
    energies[block - first] = sum
  }
  const energy = (block: number) => energies[block - first]
  const loudestBetween = (start: number, end: number) => {
    let loudest = 0
    for (let block = Math.max(first, start); block < end; block++) {
      loudest = Math.max(loudest, energy(block))
    }
    return loudest
  }

  let steepest = -1
  let most = 0
  for (let block = from; block < to; block++) {
    const rise = energy(block) - loudestBetween(block - LOOKBACK_BLOCKS, block)
    if (rise > most) {
      most = rise
      steepest = block
    }
  }
  if (steepest < 0) return Math.min(Math.max(centre, 0), mono.length)
  const before = loudestBetween(steepest - LAG_BLOCKS - LOOKBACK_BLOCKS, steepest - LAG_BLOCKS)
  const level = before + (energy(steepest) - before) * 0.01
  let start = steepest
  while (start > Math.max(first, steepest - LAG_BLOCKS) && energy(start - 1) > level) start--
  // The attack may begin partway into the block before, below the level: start there.
  return Math.max(0, start - 1) * BLOCK
}

/**
 * Every candidate hit in the audio, sorted by frame, each placed on the first frame of its attack.
 * No two are closer than `MIN_SLICE_SECONDS`: of two close hits the more salient stays. Run it once
 * per loop, then filter with `pickOnsets`.
 */
export function findOnsets(channels: readonly Float32Array[], sampleRate: number): Onset[] {
  const mono = mixToMono(channels)
  if (mono.length === 0) return []
  const flux = spectralFlux(mono)
  let loudest = 0
  for (const value of flux) loudest = Math.max(loudest, value)
  if (loudest === 0) return []
  for (let hop = 0; hop < flux.length; hop++) flux[hop] /= loudest
  const median = movingMedian(flux, MEDIAN_HOPS)

  const candidates: Onset[] = []
  for (let hop = 0; hop < flux.length; hop++) {
    const salience = flux[hop] - median[hop]
    if (salience <= SALIENCE_FLOOR) continue
    let peak = true
    for (let other = hop - PEAK_HOPS; other <= hop + PEAK_HOPS && peak; other++) {
      if (other === hop || other < 0 || other >= flux.length) continue
      // Of equal neighbours, the first is the peak.
      if (flux[other] > flux[hop] || (flux[other] === flux[hop] && other < hop)) peak = false
    }
    if (peak) candidates.push({ frame: attackStart(mono, hop * HOP), salience })
  }

  const gap = Math.round(MIN_SLICE_SECONDS * sampleRate)
  const kept: Onset[] = []
  for (const candidate of candidates.sort((a, b) => b.salience - a.salience)) {
    if (kept.every((onset) => Math.abs(onset.frame - candidate.frame) >= gap)) kept.push(candidate)
  }
  return kept.sort((a, b) => a.frame - b.frame)
}

/** The salience a hit needs at `sensitivity` (0–100): the higher the sensitivity, the lower. */
export const salienceNeeded = (sensitivity: number) => {
  const left = 1 - Math.min(Math.max(sensitivity, 0), 100) / 100
  return SALIENCE_FLOOR + 0.6 * left ** 3
}

/**
 * The hits that count at `sensitivity` (0–100), sorted by frame. The hits at one sensitivity are
 * always among those at a higher one.
 */
export const pickOnsets = (onsets: readonly Onset[], sensitivity: number): Onset[] =>
  onsets.filter((onset) => onset.salience > salienceNeeded(sensitivity))

/** The `count` most salient of `onsets`, sorted by frame. */
export function strongest(onsets: readonly Onset[], count: number): Onset[] {
  if (onsets.length <= count) return [...onsets]
  return [...onsets]
    .sort((a, b) => b.salience - a.salience || a.frame - b.frame)
    .slice(0, Math.max(0, count))
    .sort((a, b) => a.frame - b.frame)
}
