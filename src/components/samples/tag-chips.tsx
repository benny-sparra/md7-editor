/**
 * The Library's tag filter (docs/plan/tagging.md §4, tagging-comparison.md §4): a chip for each of
 * the most used tags, plus More tags… for the rest. Clicking a chip requires its tag; its − button
 * excludes it. The chips are one tab stop, moved along with the arrow keys, Home and End; on a
 * chip, Enter or Space toggles required and `-` or Delete toggles excluded. Each chip's count
 * follows the other filters, and a chip that would leave nothing is dimmed but stays.
 */
import { Check, Minus } from 'lucide-react'
import { useId, useRef, useState, type KeyboardEvent } from 'react'
import { useTranslation } from 'react-i18next'

import { useRovingFocus } from '@/hooks/use-roving-focus'
import { cn } from '@/lib/utils'
import { tagKey } from '@/lib/workspace/samples-shared'
import { topTags, type TagCount } from '@/lib/workspace/tags'
import { inputClass } from '@/components/ui/controls'

export type ChipState = 'off' | 'required' | 'excluded'

// jsdom has no popover API; there the list is shown and hidden by state instead.
const POPOVER = typeof HTMLElement !== 'undefined' && 'showPopover' in HTMLElement.prototype

/** How many of the most used tags show as chips; the rest are under More tags…. */
const CHIPS_SHOWN = 12

interface TagChipsProps {
  /** Every tag with how many samples carry it, which ranks them. */
  tags: readonly TagCount[]
  /** The same tags counted against the other filters (`facetTags`), which the chips show. */
  facets: readonly TagCount[]
  /** Tags a sample must carry. */
  required: readonly string[]
  /** Tags a sample must not carry. */
  excluded: readonly string[]
  onChange: (required: string[], excluded: string[]) => void
}

const has = (list: readonly string[], tag: string) =>
  list.some((each) => tagKey(each) === tagKey(tag))
const without = (list: readonly string[], tag: string) =>
  list.filter((each) => tagKey(each) !== tagKey(tag))

export function TagChips({ tags, facets, required, excluded, onChange }: TagChipsProps) {
  const { t, i18n } = useTranslation()
  const id = useId()
  const popover = useRef<HTMLDivElement>(null)
  const filterField = useRef<HTMLInputElement>(null)
  const [open, setOpen] = useState(false)
  const [filter, setFilter] = useState('')
  // Tags chosen from More tags…, kept in the row once turned off again.
  const [pinned, setPinned] = useState<readonly string[]>([])

  const stateOf = (tag: string): ChipState =>
    has(required, tag) ? 'required' : has(excluded, tag) ? 'excluded' : 'off'
  const facet = new Map(facets.map(({ tag, count }) => [tagKey(tag), count]))
  const countOf = (tag: string) => facet.get(tagKey(tag)) ?? 0

  // The most used tags, then any filtered on or chosen from More tags…; a filtered tag no sample
  // carries any more stays, so it can be turned off.
  const row: string[] = topTags(tags, CHIPS_SHOWN).map(({ tag }) => tag)
  for (const tag of [...pinned, ...required, ...excluded]) {
    if (!has(row, tag)) row.push(tags.find((each) => tagKey(each.tag) === tagKey(tag))?.tag ?? tag)
  }
  const rest = tags.filter(({ tag }) => !has(row, tag))
  const shown = rest.filter(({ tag }) => tagKey(tag).includes(tagKey(filter)))
  const chip = useRovingFocus(row.length)
  const option = useRovingFocus(shown.length)

  const toggleRequired = (tag: string) =>
    stateOf(tag) === 'required'
      ? onChange(without(required, tag), [...excluded])
      : onChange([...without(required, tag), tag], without(excluded, tag))
  const toggleExcluded = (tag: string) =>
    stateOf(tag) === 'excluded'
      ? onChange([...required], without(excluded, tag))
      : onChange(without(required, tag), [...without(excluded, tag), tag])

  const choose = (tag: string) => {
    setPinned((current) => (has(current, tag) ? current : [...current, tag]))
    setFilter('')
    onChange([...without(required, tag), tag], without(excluded, tag))
    if (POPOVER) popover.current?.hidePopover()
    setOpen(false)
  }

  if (row.length === 0) return null
  const number = (value: number) => new Intl.NumberFormat(i18n.language).format(value)
  const samples = (count: number) => t('library.chips.samples', { count })

  return (
    <div
      role="group"
      aria-labelledby={`${id}-label`}
      className="flex flex-wrap items-center gap-1.5 p-0.5"
    >
      <span id={`${id}-label`} className="sr-only">
        {t('library.chips.label')}
      </span>
      <span id={`${id}-hint`} hidden>
        {t('library.chips.hint')}
      </span>
      <span id={`${id}-none`} hidden>
        {t('library.chips.noneMatch')}
      </span>
      {row.map((tag, index) => {
        const state = stateOf(tag)
        const count = countOf(tag)
        // Turning a tag on would leave nothing, so it is dimmed; set chips never are.
        const dim = state === 'off' && count === 0
        const roving = chip.item(index)
        return (
          <span
            key={tagKey(tag)}
            className={cn(
              'group inline-flex items-stretch rounded-sm border text-xs transition-colors has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-glow',
              state === 'required' && 'border-accent bg-accent text-on-accent',
              state === 'excluded' && 'border-error bg-background text-foreground',
              state === 'off' &&
                (dim
                  ? 'border-dashed border-field-edge bg-background text-muted-foreground hover:bg-raised'
                  : 'border-field-edge bg-background text-foreground hover:bg-raised'),
            )}
          >
            <button
              ref={roving.ref}
              type="button"
              tabIndex={roving.tabIndex}
              aria-label={t(`library.chips.${state}`, { tag, samples: samples(count) })}
              aria-describedby={dim ? `${id}-hint ${id}-none` : `${id}-hint`}
              className="inline-flex items-center gap-1 py-0.5 pr-1 pl-2 focus-visible:outline-none"
              onFocus={roving.onFocus}
              onClick={() => toggleRequired(tag)}
              onKeyDown={(event: KeyboardEvent) => {
                if (event.key === '-' || event.key === 'Delete') {
                  event.preventDefault()
                  toggleExcluded(tag)
                } else {
                  roving.onKeyDown(event)
                }
              }}
            >
              {state === 'required' && <Check size={12} aria-hidden />}
              <span className={cn(state === 'excluded' && 'line-through decoration-error')}>
                {tag}
              </span>
              <span aria-hidden className={cn(state !== 'required' && 'text-muted-foreground')}>
                {number(count)}
              </span>
            </button>
            {/* Out of the tab order (the chip's `-` key does the same) but always there for
                screen readers; shown on hover and focus, and while the tag is excluded. */}
            <button
              type="button"
              tabIndex={-1}
              aria-label={t('library.chips.exclude', { tag })}
              aria-pressed={state === 'excluded'}
              className={cn(
                'inline-flex items-center rounded-r-sm border-l border-current/30 px-1',
                {
                  required: 'text-on-accent',
                  excluded: 'text-error',
                  off: 'text-muted-foreground',
                }[state],
                state !== 'excluded' &&
                  'opacity-0 group-focus-within:opacity-100 group-hover:opacity-100',
              )}
              onClick={() => toggleExcluded(tag)}
            >
              <Minus size={12} aria-hidden />
            </button>
          </span>
        )
      })}
      {rest.length > 0 && (
        <>
          <button
            type="button"
            aria-expanded={open}
            aria-controls={`${id}-more`}
            popoverTarget={POPOVER ? `${id}-more` : undefined}
            onClick={POPOVER ? undefined : () => setOpen(!open)}
            className="rounded-sm px-1.5 py-0.5 text-xs text-glow underline-offset-2 hover:underline focus-visible:outline-2 focus-visible:outline-glow"
          >
            {t('library.chips.more', { count: rest.length })}
          </button>
          <div
            ref={popover}
            id={`${id}-more`}
            popover={POPOVER ? 'auto' : undefined}
            hidden={!POPOVER && !open}
            onToggle={(event) => {
              const opened = event.newState === 'open'
              setOpen(opened)
              if (opened) filterField.current?.focus()
            }}
            role="dialog"
            aria-labelledby={`${id}-more-title`}
            className="m-auto w-[min(20rem,calc(100vw-2rem))] rounded-sm border border-black/60 bg-surface p-3 text-foreground shadow-[0_18px_40px_rgb(0_0_0/0.55)] backdrop:bg-black/40"
          >
            <h3 id={`${id}-more-title`} className="mb-2 text-sm text-heading">
              {t('library.chips.moreTitle', { count: rest.length })}
            </h3>
            <input
              ref={filterField}
              type="search"
              aria-label={t('library.chips.moreFilter')}
              placeholder={t('library.chips.moreFilter')}
              className={`${inputClass} mb-2 w-full`}
              value={filter}
              onChange={(event) => setFilter(event.target.value)}
            />
            {shown.length === 0 ? (
              <p className="text-sm text-muted-foreground">{t('library.chips.moreNone')}</p>
            ) : (
              <ul
                aria-label={t('library.chips.moreList')}
                className="flex max-h-60 flex-col gap-0.5 overflow-y-auto"
              >
                {shown.map(({ tag }, index) => {
                  const roving = option.item(index)
                  const count = countOf(tag)
                  return (
                    <li key={tagKey(tag)}>
                      <button
                        ref={roving.ref}
                        type="button"
                        tabIndex={roving.tabIndex}
                        aria-label={t('library.chips.option', { tag, samples: samples(count) })}
                        className={cn(
                          'flex w-full items-center gap-2 rounded-sm px-2 py-1 text-left text-sm hover:bg-raised focus-visible:outline-2 focus-visible:outline-glow',
                          count === 0 ? 'text-muted-foreground' : 'text-foreground',
                        )}
                        onFocus={roving.onFocus}
                        onKeyDown={roving.onKeyDown}
                        onClick={() => choose(tag)}
                      >
                        <span className="min-w-0 flex-1 truncate">{tag}</span>
                        <span aria-hidden className="text-xs text-muted-foreground">
                          {number(count)}
                        </span>
                      </button>
                    </li>
                  )
                })}
              </ul>
            )}
          </div>
        </>
      )}
    </div>
  )
}
