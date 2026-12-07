import { describe, expect, it } from 'vitest'

import { nameWords, suggestRole, suggestSampleRole } from './roles'
import type { SampleRole } from './types'

describe('nameWords', () => {
  it.each([
    ['Kick 01.wav', ['kick', '01']],
    ['TR808_BD.wav', ['tr', '808', 'bd']],
    ['OpenHat', ['open', 'hat']],
    ['HHOpen-2.aif', ['hh', 'open', '2']],
    ['BD01', ['bd', '01']],
    ['808Kick', ['808', 'kick']],
    ['snare (rim) v2', ['snare', 'rim', 'v', '2']],
    ['', []],
  ])('splits %j', (name, words) => {
    expect(nameWords(name)).toEqual(words)
  })
})

describe('suggestRole', () => {
  // The table in docs/plan/tagging.md §5, one name per word or rule.
  const table: [string, SampleRole | undefined][] = [
    ['Kick 01.wav', 'kick'],
    ['kik.wav', 'kick'],
    ['KCK_hard', 'kick'],
    ['TR808_BD.wav', 'kick'],
    ['BassDrum', 'kick'],
    ['Bass Drum 2', 'kick'],
    ['Sub Kick', 'kick'],
    ['Snare.wav', 'snare'],
    ['snr_tight', 'snare'],
    ['SD 3', 'snare'],
    ['Rim', 'rim'],
    ['Rimshot', 'rim'],
    ['RS', 'rim'],
    ['SideStick', 'rim'],
    ['stick', 'rim'],
    ['Clap', 'clap'],
    ['clp-1', 'clap'],
    ['CP', 'clap'],
    ['CHH', 'closed-hat'],
    ['CH 01', 'closed-hat'],
    ['ClosedHat', 'closed-hat'],
    ['HiHat', 'closed-hat'],
    ['hihat', 'closed-hat'],
    ['HH', 'closed-hat'],
    ['Hat 3', 'closed-hat'],
    ['OHH', 'open-hat'],
    ['OH', 'open-hat'],
    ['OpenHat', 'open-hat'],
    ['Hat Open', 'open-hat'],
    ['HH_open', 'open-hat'],
    ['Tom', 'tom'],
    ['TM', 'tom'],
    ['LT', 'tom'],
    ['MT', 'tom'],
    ['HT', 'tom'],
    ['Cymbal', 'cymbal'],
    ['Crash', 'cymbal'],
    ['Ride Bell', 'cymbal'],
    ['CY', 'cymbal'],
    ['CR', 'cymbal'],
    ['RD', 'cymbal'],
    ['Splash', 'cymbal'],
    ['China', 'cymbal'],
    ['Perc 4', 'perc'],
    ['Shaker', 'perc'],
    ['Conga Hi', 'perc'],
    ['Bongo', 'perc'],
    ['Cowbell', 'perc'],
    ['CB', 'perc'],
    ['Tamb', 'perc'],
    ['Clave', 'perc'],
    ['Wood Block', 'perc'],
    ['Bass C2', 'bass'],
    ['Sub', 'bass'],
    ['Synth Bass', 'bass'],
    ['Synth', 'synth'],
    ['Stab', 'synth'],
    ['Chord Am', 'synth'],
    ['Pad', 'synth'],
    ['Lead', 'synth'],
    ['Pluck', 'synth'],
    ['Vox', 'vox'],
    ['Vocal Chop', 'vox'],
    ['Voice', 'vox'],
    ['Chant', 'vox'],
    ['FX', 'fx'],
    ['SFX 2', 'fx'],
    ['Riser', 'fx'],
    ['Impact', 'fx'],
    ['Noise', 'fx'],
    ['Sweep Up', 'fx'],
    ['Kicks', 'kick'],
    ['Claps', 'clap'],
    ['Vocals', 'vox'],
    // Whole words only.
    ['Kickstart', undefined],
    ['Ridge', undefined],
    ['Chop', undefined],
    ['Open', undefined],
    ['Drum', undefined],
    ['hit_014', undefined],
    ['Untitled 3', undefined],
  ]

  it.each(table)('suggests for %j: %j', (name, role) => {
    expect(suggestRole(name)).toBe(role)
  })

  it('uses the nearest folder with a role word when the name has none', () => {
    expect(suggestRole('014.wav', ['Drums', 'Kicks'])).toBe('kick')
    expect(suggestRole('014.wav', ['Snares', 'Tight'])).toBe('snare')
    expect(suggestRole('014.wav', ['Drums'])).toBeUndefined()
    expect(suggestRole('014.wav')).toBeUndefined()
  })

  it('lets the name win over the folder', () => {
    expect(suggestRole('Clap 2.wav', ['Snares'])).toBe('clap')
  })
})

describe('suggestSampleRole', () => {
  const sample = (name: string, fileName: string, tags: string[] = [], role?: SampleRole) => ({
    name,
    source: { fileName, info: null },
    tags,
    ...(role ? { role } : {}),
  })

  it('reads the name, then the original file name with the folder tags', () => {
    expect(suggestSampleRole(sample('Kick 1', 'x.wav'))).toBe('kick')
    expect(suggestSampleRole(sample('My sound', 'snare.wav'))).toBe('snare')
    expect(suggestSampleRole(sample('014', '014.wav', ['808', 'Claps']))).toBe('clap')
    expect(suggestSampleRole(sample('014', '014.wav'))).toBeUndefined()
  })

  it('offers nothing once the sample has a role', () => {
    expect(suggestSampleRole(sample('Kick 1', 'kick.wav', [], 'snare'))).toBeUndefined()
  })
})
