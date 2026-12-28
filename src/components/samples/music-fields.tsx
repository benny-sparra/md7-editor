/**
 * Tempo and key on the Samples screen (docs/plan/import-metadata.md §4): the Library's filters for
 * them, and the chosen sample's own, to set or correct.
 */
import { useId, useState } from 'react'
import { useTranslation } from 'react-i18next'

import type { MusicChange } from '@/hooks/use-import'
import { cn } from '@/lib/utils'
import { cleanBpm } from '@/lib/wav/loop-info'
import { BPM_RANGE, type MusicalKey } from '@/lib/wav/types'
import { ALL_KEYS, type KeyCount } from '@/lib/workspace/tags'
import type { LibrarySample, SampleQuery } from '@/lib/workspace/types'
import { formatBpm } from '@/components/format'
import { musicalKeyName } from '@/components/messages'
import { inputClass } from '@/components/ui/controls'

/** The tempo typed, or undefined while it isn't one. */
const bpmOf = (text: string) => (text.trim() === '' ? undefined : cleanBpm(Number(text)))

/** A key as an option's value. */
const keyId = (key: MusicalKey | undefined) =>
  key ? `${key.tonic}${key.minor === undefined ? '' : key.minor ? 'm' : 'M'}` : ''
const keyFrom = (id: string) => ALL_KEYS.find((key) => keyId(key) === id)

/** A sample's tempo and key as text, for the facts beside its name. */
export function musicFacts(
  t: Parameters<typeof formatBpm>[0],
  sample: LibrarySample | undefined,
  language: string,
): string[] {
  const { bpm, key } = sample?.music ?? {}
  return [
    ...(bpm === undefined ? [] : [formatBpm(t, bpm, language)]),
    ...(key === undefined ? [] : [musicalKeyName(t, key)]),
  ]
}

/** One end of the tempo filter. It filters as soon as what's typed is a tempo. */
function BpmBound({
  label,
  describedBy,
  value,
  onChange,
}: {
  label: string
  describedBy: string
  value: number | undefined
  onChange: (bpm: number | undefined) => void
}) {
  const [text, setText] = useState(value === undefined ? '' : String(value))
  // The filter was changed from elsewhere, as when an import clears every filter.
  if (bpmOf(text) !== value) setText(value === undefined ? '' : String(value))
  return (
    <input
      type="number"
      step="any"
      min={BPM_RANGE.min}
      max={BPM_RANGE.max}
      aria-label={label}
      aria-describedby={describedBy}
      className={cn(inputClass, 'w-20')}
      value={text}
      onChange={(event) => {
        setText(event.target.value)
        onChange(bpmOf(event.target.value))
      }}
    />
  )
}

/** Filters the Library to tempos between two ends, either of which can be left empty. */
export function BpmFilter({
  value = {},
  onChange,
}: {
  value: SampleQuery['bpm']
  onChange: (bpm: SampleQuery['bpm']) => void
}) {
  const { t } = useTranslation()
  const hintId = useId()
  const change = (next: { min: number | undefined; max: number | undefined }) =>
    onChange(
      next.min === undefined && next.max === undefined
        ? undefined
        : {
            ...(next.min === undefined ? {} : { min: next.min }),
            ...(next.max === undefined ? {} : { max: next.max }),
          },
    )
  return (
    <div role="group" aria-label={t('music.filterBpm')} className="flex items-center gap-1.5">
      <span id={hintId} hidden>
        {t('music.bpmHint', BPM_RANGE)}
      </span>
      <span aria-hidden className="text-xs text-muted-foreground">
        {t('music.bpm')}
      </span>
      <BpmBound
        label={t('music.slowest')}
        describedBy={hintId}
        value={value.min}
        onChange={(min) => change({ min, max: value.max })}
      />
      <span aria-hidden>–</span>
      <BpmBound
        label={t('music.fastest')}
        describedBy={hintId}
        value={value.max}
        onChange={(max) => change({ min: value.min, max })}
      />
    </div>
  )
}

/** Filters the Library by key: only the keys its samples are in are offered. */
export function KeyFilter({
  value,
  keys,
  onChange,
}: {
  value: MusicalKey | undefined
  keys: readonly KeyCount[]
  onChange: (key: MusicalKey | undefined) => void
}) {
  const { t } = useTranslation()
  return (
    <select
      aria-label={t('music.filterKey')}
      className={cn(inputClass, 'max-w-44')}
      value={keyId(value)}
      onChange={(event) => onChange(keyFrom(event.target.value))}
    >
      <option value="">{t('music.anyKey')}</option>
      {keys.map(({ key, count }) => (
        <option key={keyId(key)} value={keyId(key)}>
          {t('music.keyOption', { key: musicalKeyName(t, key), count })}
        </option>
      ))}
    </select>
  )
}

/**
 * The chosen sample's tempo and key. Give it the sample's id as its React key. A tempo is saved on
 * Enter or on leaving the field; one out of range is refused on Enter, and put back on leaving.
 */
export function MusicFields({
  sample,
  onChange,
}: {
  sample: LibrarySample
  onChange: (change: MusicChange) => Promise<unknown>
}) {
  const { t } = useTranslation()
  const hintId = useId()
  const { bpm, key } = sample.music ?? {}
  const saved = bpm === undefined ? '' : String(bpm)
  // What's typed, until it's saved.
  const [draft, setDraft] = useState<string | null>(null)

  const save = async (input: HTMLInputElement) => {
    const text = input.value
    const typed = bpmOf(text)
    const valid = input.validity.valid && (text === '' || typed !== undefined)
    if (valid && typed !== bpm) await onChange({ bpm: typed ?? null })
    setDraft((now) => (now === text ? null : now))
  }

  return (
    <span className="flex flex-wrap items-center gap-2">
      <form
        className="flex items-center gap-1.5"
        onSubmit={(event) => {
          event.preventDefault()
          const input = event.currentTarget.elements.namedItem('bpm')
          // Out of range, the browser says so and what was typed stays to be put right.
          if (input instanceof HTMLInputElement && input.reportValidity()) void save(input)
        }}
      >
        <input
          type="number"
          name="bpm"
          step="any"
          min={BPM_RANGE.min}
          max={BPM_RANGE.max}
          autoComplete="off"
          aria-label={t('music.bpmOf', { name: sample.name })}
          aria-describedby={hintId}
          className={cn(inputClass, 'w-20')}
          value={draft ?? saved}
          onChange={(event) => setDraft(event.target.value)}
          onBlur={(event) => {
            if (draft !== null) void save(event.currentTarget)
          }}
        />
        <span aria-hidden className="text-xs text-muted-foreground">
          {t('music.bpm')}
        </span>
        <span id={hintId} hidden>
          {t('music.bpmHint', BPM_RANGE)}
        </span>
      </form>
      <select
        aria-label={t('music.keyOf', { name: sample.name })}
        className={inputClass}
        value={keyId(key)}
        onChange={(event) => void onChange({ key: keyFrom(event.target.value) ?? null })}
      >
        <option value="">{t('music.noKey')}</option>
        {ALL_KEYS.map((each) => (
          <option key={keyId(each)} value={keyId(each)}>
            {musicalKeyName(t, each)}
          </option>
        ))}
      </select>
    </span>
  )
}
