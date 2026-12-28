/**
 * Turns the codes `src/lib/` and the hooks report into text: validation issues, error codes,
 * parameter values and note names.
 */
import type { TFunction } from 'i18next'

import { KIT_FIRST_NOTE, type Issue } from '@/lib/card/types'
import type { DeviceErrorCode } from '@/lib/device/errors'
import type { PatchSynthErrorCode } from '@/lib/patches/synth'
import type { EditIssueCode } from '@/lib/wav/edit'
import type { MusicalKey } from '@/lib/wav/types'
import type { ParamSnapshot } from '@/lib/params/sync'
import type { ParamDef, ParamDisplay } from '@/lib/params/types'

/**
 * Looks up a key that is only known at run time, such as a parameter's `labelKey`. Typed keys
 * should use `t` directly so the compiler checks them.
 */
export function tKey(t: TFunction, key: string, options?: Record<string, unknown>): string {
  return (t as unknown as (key: string, options?: Record<string, unknown>) => string)(key, options)
}

const NOTE_NAMES = ['C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'A♯', 'B'] as const

/** A note's name without its octave, such as F♯. */
const pitchName = (note: number) => NOTE_NAMES[((note % 12) + 12) % 12]

/** Scientific pitch name with middle C as C4, as the MD-7 labels its keys: 60 → `C4`. */
export function noteName(note: number): string {
  return `${pitchName(note)}${Math.floor(note / 12) - 1}`
}

/** The key name for kit index `key` (0 = C4 … 12 = C5). */
export function kitKeyName(key: number): string {
  return noteName(KIT_FIRST_NOTE + key)
}

/** The message key for an issue code. */
function issueKey(code: Issue['code']): string {
  return `issues.${code}`
}

/** The issue's sentence, with its `data` values (and its slot and path) filled in. */
export function issueMessage(t: TFunction, issue: Issue): string {
  const data: Record<string, unknown> = { ...issue.data, slot: issue.slot, path: issue.path }
  if (issue.code === 'kit.unknown-slot' && typeof issue.data?.key === 'number') {
    data.keyName = kitKeyName(issue.data.key)
  }
  if (issue.code === 'kit.invalid-entry' && typeof issue.data?.index === 'number') {
    data.keyName = kitKeyName(issue.data.index)
  }
  if (typeof issue.data?.field === 'string') {
    data.field = tKey(t, `fields.${issue.data.field}`, { defaultValue: issue.data.field })
  }
  // The card's root has no name to show, and is where the sets' shared samples go.
  const root = issue.code === 'folder.over-limit' && !issue.path ? '-root' : ''
  return tKey(t, `${issueKey(issue.code)}${root}`, data)
}

/** The message key for a device error code. */
function errorKey(code: DeviceErrorCode | EditIssueCode | PatchSynthErrorCode): string {
  return `errors.${code}`
}

export function errorMessage(
  t: TFunction,
  code: DeviceErrorCode | EditIssueCode | PatchSynthErrorCode,
): string {
  return tKey(t, errorKey(code))
}

/** A parameter value from `ParamDef.format`, as text. */
export function paramValue(t: TFunction, display: ParamDisplay, locale: string): string {
  if (display.kind === 'option') return tKey(t, display.labelKey)
  const number = new Intl.NumberFormat(locale, {
    minimumFractionDigits: display.fractionDigits,
    maximumFractionDigits: display.fractionDigits,
    signDisplay: display.signed ? 'exceptZero' : 'auto',
  }).format(display.value)
  return display.unit ? tKey(t, `units.${display.unit}`, { value: number }) : number
}

/** Why the MD-7 didn't take a change to one of `params`. */
export function paramProblem(
  t: TFunction,
  problem: NonNullable<ParamSnapshot['problem']>,
  params: readonly ParamDef[],
  language: string,
): string | null {
  const def = params.find((each) => each.id === problem.id)
  if (!def) return null
  const name = tKey(t, def.labelKey)
  if (problem.code === 'kept') {
    const value = paramValue(t, def.format(problem.value), language)
    if (def.id === 'octave') return t('live.kept.octave', { value })
    return t('live.kept.other', { name, value })
  }
  if (problem.code === 'busy') return t('live.busy', { name })
  return t('live.failed', { name, reason: errorMessage(t, `device.${problem.code}`) })
}

/** A key as text: `A minor`, or just `A` when the scale isn't known. */
export function musicalKeyName(t: TFunction, { tonic, minor }: MusicalKey): string {
  const note = pitchName(tonic)
  if (minor === undefined) return note
  return minor ? t('music.minorKey', { note }) : t('music.majorKey', { note })
}
