/**
 * Tempo and key from a file's name (docs/plan/import-metadata.md §9), for when the file itself
 * says nothing: `Loop_120_Am.wav`. Most packs put them there, but names hold other numbers and
 * letters too, so anything unclear, or said twice differently, is left out.
 */
import { cleanBpm } from '@/lib/wav/loop-info'
import type { MusicalKey, SampleMusic } from '@/lib/wav/types'

/** A number with no unit counts as a tempo only within this. */
const BARE_BPM = { min: 60, max: 200 }

const BAR_BEATS = 4
/** How far from whole bars, in beats, a loop may be at its true tempo. */
const BAR_TOLERANCE = 0.05

/** Instruments named with a number in that range, with it: `Juno 106`, `SH-101`, `CR-78`. */
const GEAR =
  /(?<![a-z])(?:juno|ju|sh|cr|tr|tb|jx|jp|mc|mpc|sp|dx|ms|sk)[\s_-]*\d+[a-z]?(?![a-z\d])/gi

const WITH_UNIT =
  /(?<![\d.])(\d{2,3}(?:\.\d{1,2})?)[\s_-]*bpm(?![a-z])|(?<![a-z])bpm[\s_-]*(\d{2,3}(?:\.\d{1,2})?)(?![\d.])/gi
/** A whole number on its own, not zero-padded: `061` counts files. */
const BARE = /(?<![\p{L}\d.#♯])([1-9]\d{1,2})(?![\p{L}\d.#♯])/gu

const LETTERS: Readonly<Record<string, number>> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 }

/**
 * A note and what follows it, standing apart from other letters and digits. A lone letter says
 * nothing (`Take A`), so it needs a sharp or flat, or a scale.
 */
const KEY =
  /(?<![\p{L}\d#♯♭])([A-Ga-g])(#|♯|b|♭)?(?:([\s_-]?)(minor|major|min|maj|m))?(?![\p{L}\d#♯♭])/giu

/** The one value in `values`, or undefined if there's none or they differ. */
function only<T>(values: readonly T[], same: (a: T, b: T) => boolean): T | undefined {
  return values.length > 0 && values.every((value) => same(value, values[0]))
    ? values[0]
    : undefined
}

/**
 * Whether audio of `seconds` lasts whole bars at `bpm`. Most bare numbers in names are counters,
 * velocities or note numbers (`Club Beat 130` runs at 120), and this tells them from tempos.
 */
function wholeBars(bpm: number, seconds: number): boolean {
  const bars = (bpm * seconds) / 60 / BAR_BEATS
  const whole = Math.round(bars)
  return whole >= 1 && Math.abs(bars - whole) * BAR_BEATS <= BAR_TOLERANCE
}

function bpmFrom(name: string, loopSeconds: number | null): number | undefined {
  const same = (a: number, b: number) => a === b
  const stated = [...name.matchAll(WITH_UNIT)].map((match) => Number(match[1] ?? match[2]))
  if (stated.length > 0) return cleanBpm(only(stated, same) ?? NaN)
  if (loopSeconds === null) return undefined
  const bare = [...name.replace(GEAR, ' ').matchAll(BARE)]
    .map((match) => Number(match[1]))
    .filter((value) => value >= BARE_BPM.min && value <= BARE_BPM.max)
  const bpm = only(bare, same)
  return bpm !== undefined && wholeBars(bpm, loopSeconds) ? bpm : undefined
}

function keyFrom(name: string): MusicalKey | undefined {
  const keys: MusicalKey[] = []
  for (const [, letter, accidental = '', gap = '', scale = ''] of name.matchAll(KEY)) {
    const upper = letter === letter.toUpperCase()
    const long = scale.length > 1
    if (!accidental && !scale) continue
    // `Am` is a key, but `am`, `AM` and `A m` aren't; `amin` is, and `a min` isn't.
    if (scale && !long && (scale !== 'm' || gap !== '')) continue
    if (!upper && !(long && gap === '')) continue
    if (accidental === 'B') continue
    const shift = accidental === '' ? 0 : accidental === '#' || accidental === '♯' ? 1 : -1
    const tonic = (LETTERS[letter.toUpperCase()] + shift + 12) % 12
    keys.push({ tonic, ...(scale ? { minor: /^m(?:in|inor)?$/i.test(scale) } : {}) })
  }
  return only(keys, (a, b) => a.tonic === b.tonic && a.minor === b.minor)
}

/**
 * The tempo and key `name`, without its extension, gives. `loopSeconds` is how long a loop lasts,
 * or null for a one-shot, whose name gives a tempo only with the unit.
 */
export function musicFromName(name: string, loopSeconds: number | null): SampleMusic {
  const bpm = bpmFrom(name, loopSeconds)
  const key = keyFrom(name)
  return { ...(bpm === undefined ? {} : { bpm }), ...(key === undefined ? {} : { key }) }
}
