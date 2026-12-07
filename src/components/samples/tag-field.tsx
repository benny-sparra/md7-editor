/**
 * A New tag field for one sample (docs/plan/tagging.md §4.1). As you type, a menu under it lists
 * the Library's tags that contain the text and that the sample doesn't have yet (an ARIA 1.2
 * combobox with a listbox). `Down` and `Up` move through the menu, `Enter` adds the highlighted
 * tag or else what was typed, `Escape` closes the menu, and a click adds a tag. The sample's own
 * tags show as chips beside it (`SampleTags`), so it lists nothing else.
 */
import { useId, useState, type KeyboardEvent } from 'react'
import { useTranslation } from 'react-i18next'

import { cn } from '@/lib/utils'
import { tagKey } from '@/lib/workspace/samples-shared'
import { tagStates, type TagCount } from '@/lib/workspace/tags'
import type { LibrarySample } from '@/lib/workspace/types'
import { inputClass } from '@/components/ui/controls'
import type { TagAction, TagReport } from './tags-popover'

/** The most tags the menu lists at once; typing more narrows it. */
const SHOWN = 8

/** The option after (or before) `from` in a menu of `count`, wrapping round; -1 is none. */
function step(from: number, count: number, down: boolean): number {
  if (from < 0) return down ? 0 : count - 1
  return (from + (down ? 1 : -1) + count) % count
}

export function TagField({
  sample,
  tags,
  onTag,
  report,
  suggestions,
}: {
  sample: Pick<LibrarySample, 'tags'>
  /** Every tag in the Library, or every tag on a patch for a patch's field. */
  tags: readonly TagCount[]
  onTag: TagAction
  /** What to say after a change, for targets that aren't samples; counts samples by default. */
  report?: TagReport | undefined
  /** The menu's name, for tags from somewhere other than the Library. */
  suggestions?: string | undefined
}) {
  const { t } = useTranslation()
  const id = useId()
  const [text, setText] = useState('')
  const [working, setWorking] = useState(false)
  const [said, setSaid] = useState('')
  const [focused, setFocused] = useState(false)
  // Escape closes the menu until the text changes.
  const [dismissed, setDismissed] = useState(false)
  // The highlighted option, or -1 for none.
  const [active, setActive] = useState(-1)

  const typed = text.trim()
  const counts = new Map(tags.map(({ tag, count }) => [tagKey(tag), count]))
  // The Library's tags this sample doesn't have that contain the text, in the picker's order.
  const matches = typed
    ? tagStates(tags, [sample], typed)
        .filter(({ state }) => state === 'none')
        .slice(0, SHOWN)
        .map(({ tag }) => tag)
    : []
  const open = focused && !dismissed && matches.length > 0
  const highlighted = open && active >= 0 ? matches[active] : undefined

  const add = async (given: string) => {
    const tag = given.trim()
    if (!tag || working) return
    // Cleared at once, so the next tag can be typed while this one is saved.
    setText('')
    setActive(-1)
    setWorking(true)
    const count = await onTag(tag, true).finally(() => setWorking(false))
    setSaid(report?.(tag, true, count) ?? t('library.bulk.tagged', { count, tag }))
  }

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      if (matches.length === 0) return
      event.preventDefault()
      setDismissed(false)
      setActive(step(open ? active : -1, matches.length, event.key === 'ArrowDown'))
    } else if (event.key === 'Enter') {
      event.preventDefault()
      void add(highlighted ?? text)
    } else if (event.key === 'Escape' && open) {
      event.preventDefault()
      setDismissed(true)
      setActive(-1)
    }
  }

  return (
    <div className="flex flex-col gap-1">
      <div className="relative">
        <input
          type="text"
          role="combobox"
          aria-label={t('tagPicker.field')}
          aria-autocomplete="list"
          aria-expanded={open}
          aria-controls={`${id}-menu`}
          aria-activedescendant={highlighted ? `${id}-${active}` : undefined}
          autoComplete="off"
          placeholder={t('tagPicker.placeholder')}
          className={cn(inputClass, 'w-full')}
          value={text}
          onChange={(event) => {
            setText(event.target.value)
            setDismissed(false)
            setActive(-1)
          }}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          onKeyDown={onKeyDown}
        />
        <div
          id={`${id}-menu`}
          role="listbox"
          aria-label={suggestions ?? t('tagPicker.suggestions')}
          hidden={!open}
          className="absolute top-full right-0 left-0 z-20 mt-1 max-h-60 overflow-y-auto rounded-sm border border-border-strong bg-raised py-1 text-sm shadow-[0_6px_16px_rgb(0_0_0/0.5)]"
        >
          {matches.map((tag, index) => (
            <div
              key={tagKey(tag)}
              id={`${id}-${index}`}
              role="option"
              aria-selected={index === active}
              tabIndex={-1}
              // Pressed rather than clicked, so the field keeps focus.
              onMouseDown={(event) => {
                event.preventDefault()
                void add(tag)
              }}
              onMouseMove={() => setActive(index)}
              className={cn(
                'flex cursor-pointer items-center justify-between gap-3 px-3 py-1.5 text-foreground',
                index === active && 'bg-raised-hover',
              )}
            >
              <span className="truncate">{tag}</span>
              <span className="shrink-0 font-mono text-xs text-muted-foreground" aria-hidden>
                {counts.get(tagKey(tag)) ?? 0}
              </span>
            </div>
          ))}
        </div>
      </div>
      <p role="status" className="text-xs text-muted-foreground">
        {said}
      </p>
    </div>
  )
}
