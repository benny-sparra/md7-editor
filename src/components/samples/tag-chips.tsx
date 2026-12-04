/**
 * The Library's tag filter (docs/plan/tagging.md §4): a chip per tag, which cycles through off,
 * required and excluded. The chips are one tab stop, moved along with the arrow keys, Home and End;
 * Enter or Space (or a click) moves a chip to its next state, which its accessible name says.
 */
import { Check, Minus } from 'lucide-react'
import { useId, useRef, useState, type KeyboardEvent } from 'react'
import { useTranslation } from 'react-i18next'

import { cn } from '@/lib/utils'
import { tagKey } from '@/lib/workspace/samples-shared'
import type { TagCount } from '@/lib/workspace/tags'

export type ChipState = 'off' | 'required' | 'excluded'

const NEXT: Record<ChipState, ChipState> = {
  off: 'required',
  required: 'excluded',
  excluded: 'off',
}

interface TagChipsProps {
  tags: readonly TagCount[]
  /** Tags a sample must carry. */
  required: readonly string[]
  /** Tags a sample must not carry. */
  excluded: readonly string[]
  onChange: (required: string[], excluded: string[]) => void
}

const chipClass: Record<ChipState, string> = {
  off: 'border-field-edge bg-background text-foreground hover:bg-raised',
  required: 'border-accent bg-accent text-on-accent',
  excluded: 'border-error bg-background text-foreground line-through decoration-error',
}

export function TagChips({ tags, required, excluded, onChange }: TagChipsProps) {
  const { t, i18n } = useTranslation()
  const id = useId()
  const [focus, setFocus] = useState(0)
  const chips = useRef<(HTMLButtonElement | null)[]>([])

  const has = (list: readonly string[], tag: string) =>
    list.some((each) => tagKey(each) === tagKey(tag))
  const stateOf = (tag: string): ChipState =>
    has(required, tag) ? 'required' : has(excluded, tag) ? 'excluded' : 'off'

  // A tag filtered on that no sample carries any more stays as a chip, so it can be turned off.
  const shown: TagCount[] = [...tags]
  for (const tag of [...required, ...excluded]) {
    if (
      !has(
        shown.map((each) => each.tag),
        tag,
      )
    )
      shown.push({ tag, count: 0 })
  }
  const stop = Math.min(focus, shown.length - 1)

  const cycle = (tag: string) => {
    const next = NEXT[stateOf(tag)]
    const without = (list: readonly string[]) => list.filter((each) => tagKey(each) !== tagKey(tag))
    onChange(
      next === 'required' ? [...without(required), tag] : without(required),
      next === 'excluded' ? [...without(excluded), tag] : without(excluded),
    )
  }

  const move = (event: KeyboardEvent, index: number) => {
    const last = shown.length - 1
    const to = {
      ArrowRight: Math.min(index + 1, last),
      ArrowDown: Math.min(index + 1, last),
      ArrowLeft: Math.max(index - 1, 0),
      ArrowUp: Math.max(index - 1, 0),
      Home: 0,
      End: last,
    }[event.key]
    if (to === undefined) return
    event.preventDefault()
    setFocus(to)
    chips.current[to]?.focus()
  }

  if (shown.length === 0) return null
  const count = (value: number) => new Intl.NumberFormat(i18n.language).format(value)

  return (
    <div
      role="group"
      aria-labelledby={`${id}-label`}
      className="flex max-h-28 flex-wrap gap-1.5 overflow-y-auto p-0.5"
    >
      <span id={`${id}-label`} className="sr-only">
        {t('library.chips.label')}
      </span>
      <span id={`${id}-hint`} hidden>
        {t('library.chips.hint')}
      </span>
      {shown.map(({ tag, count: uses }, index) => {
        const state = stateOf(tag)
        return (
          <button
            key={tagKey(tag)}
            ref={(element) => {
              chips.current[index] = element
            }}
            type="button"
            tabIndex={index === stop ? 0 : -1}
            aria-label={t(`library.chips.${state}`, {
              tag,
              samples: t('library.chips.samples', { count: uses }),
            })}
            aria-describedby={`${id}-hint`}
            className={cn(
              'inline-flex items-center gap-1 rounded-sm border px-2 py-0.5 text-xs transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-glow',
              chipClass[state],
            )}
            onFocus={() => setFocus(index)}
            onKeyDown={(event) => move(event, index)}
            onClick={() => cycle(tag)}
          >
            {state === 'required' && <Check size={12} aria-hidden />}
            {state === 'excluded' && <Minus size={12} aria-hidden className="text-error" />}
            <span>{tag}</span>
            <span aria-hidden className={state === 'required' ? '' : 'text-muted-foreground'}>
              {count(uses)}
            </span>
          </button>
        )
      })}
    </div>
  )
}
