/**
 * Board A console commands that press the MD-7's own controls (ref 02 §6, `screen_capture_cmd_task`
 * in `md7_display/main/core/synthesizer_app.c`). Each goes through the same handler as the
 * hardware. The editor only ever sends commands built here.
 *
 * The discs are left out: the console can only drive them to an absolute angle, and jumping M0 in
 * the mode menu rewrote a mode's stored volume on a real unit.
 */
import { KIT_FIRST_NOTE, KIT_KEYS } from '@/lib/card/types'

import type { ScreenPage } from './page'

/** Modes the console can switch to directly. Settings opens only from the mode menu. */
export const MODE_COMMANDS = {
  'free-play': 'tfp',
  'drum-looper': 'lp',
  'beat-sampler': 'bm',
  sequencer: 'sq',
  turntable: 'tt',
  midi: 'tm',
} as const satisfies Partial<Record<ScreenPage, string>>

export type SwitchableMode = keyof typeof MODE_COMMANDS

export const SWITCHABLE_MODES = Object.keys(MODE_COMMANDS) as SwitchableMode[]

type AuxRow = readonly [string | null, string | null, string | null]

/**
 * AUX1–3 on each page. The console has a command per mode rather than one per button, so some
 * pages have gaps. On Settings, C♯ is the hardware's own alias for AUX1.
 */
const AUX: Partial<Record<ScreenPage, AuxRow>> = {
  'free-play': [null, 'fxs', null],
  'sound-browser': [null, 'fxx', null],
  'drum-looper': ['la1', 'la2', 'la3'],
  'beat-sampler': ['k1', 'k2', 'k3'],
  sequencer: ['sa1', 'sa2', 'sa3'],
  turntable: ['tj1', 'tj2', 'tj3'],
  midi: ['tmn', 'tmu', 'tma3'],
  settings: [`kn${KIT_FIRST_NOTE + 1}`, null, null],
}

export type AuxButton = 1 | 2 | 3

/** The command for an AUX button on `page`, or null when the console has none. */
export function auxCommand(page: ScreenPage, aux: AuxButton): string | null {
  return AUX[page]?.[aux - 1] ?? null
}

/** Holds (`down`) or releases a kit key, 0 for C to 12 for the high C. */
export function keyCommand(key: number, down: boolean): string {
  if (!Number.isInteger(key) || key < 0 || key >= KIT_KEYS) throw new RangeError('No such key')
  return `${down ? 'kh' : 'kx'}${KIT_FIRST_NOTE + key}`
}

/** Holds or releases Fn: held, it shows the mode menu; released, it enters the chosen mode. */
export const fnCommand = (down: boolean) => (down ? 'nf0' : 'nf1')
