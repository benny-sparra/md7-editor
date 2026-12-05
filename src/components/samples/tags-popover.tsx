/**
 * The Tags button of the Library's bar for ticked samples, and the popover it opens: a field to add
 * a new tag to every ticked sample, and a tick box for each known tag that is ticked when they all
 * have it, mixed when some do, and puts it on or takes it off them all.
 */
import { Tag } from 'lucide-react'
import { useEffect, useId, useRef, useState, type FocusEventHandler } from 'react'
import { useTranslation } from 'react-i18next'

import { countTags, hasTag, type TagCount } from '@/lib/workspace/tags'
import type { LibrarySample } from '@/lib/workspace/types'
import { Button, inputClass } from '@/components/ui/controls'

/** The native popover gives light dismiss, Escape and focus return; jsdom lacks it, so tests toggle it. */
const POPOVER = typeof HTMLElement !== 'undefined' && 'showPopover' in HTMLElement.prototype

function TagBox({
  tag,
  state,
  onChange,
}: {
  tag: string
  state: 'all' | 'some' | 'none'
  onChange: (on: boolean) => void
}) {
  const box = useRef<HTMLInputElement>(null)
  useEffect(() => {
    if (box.current) box.current.indeterminate = state === 'some'
  })
  return (
    <label className="flex items-center gap-2 rounded-xs px-2 py-1 hover:bg-raised-hover">
      <input
        ref={box}
        type="checkbox"
        className="size-4 accent-accent"
        checked={state === 'all'}
        // A mixed box puts the tag on them all, as most tick-box menus do.
        onChange={() => onChange(state !== 'all')}
      />
      <span className="truncate">{tag}</span>
    </label>
  )
}

export function TagsPopover({
  targets,
  tags,
  busy,
  onTag,
  triggerProps,
}: {
  targets: readonly LibrarySample[]
  /** Every tag in the library. */
  tags: readonly TagCount[]
  busy: boolean
  onTag: (tag: string, on: boolean) => Promise<void>
  /** The toolbar's roving-focus props for the trigger. */
  triggerProps: { tabIndex: number; 'data-roving': string; onFocus: FocusEventHandler }
}) {
  const { t } = useTranslation()
  const id = useId()
  const panel = useRef<HTMLDivElement>(null)
  const field = useRef<HTMLInputElement>(null)
  const [open, setOpen] = useState(false)
  const [newTag, setNewTag] = useState('')
  const count = targets.length
  // The library's tags, and any on the ticked samples the library's list hasn't caught up with.
  const known = tags.map(({ tag }) => tag)
  const all = [
    ...known,
    ...countTags(targets)
      .map(({ tag }) => tag)
      .filter((tag) => !hasTag(known, tag)),
  ]
  const stateOf = (tag: string) => {
    const having = targets.filter((sample) => hasTag(sample.tags, tag)).length
    return having === 0 ? 'none' : having === count ? 'all' : 'some'
  }

  const add = async () => {
    if (!newTag.trim() || busy) return
    await onTag(newTag, true)
    setNewTag('')
  }

  return (
    <>
      <Button
        icon={<Tag size={14} aria-hidden />}
        aria-expanded={open}
        aria-controls={id}
        popoverTarget={POPOVER ? id : undefined}
        onClick={POPOVER ? undefined : () => setOpen(!open)}
        {...triggerProps}
      >
        {t('library.bulk.tags')}
      </Button>
      <div
        ref={panel}
        id={id}
        popover={POPOVER ? 'auto' : undefined}
        hidden={!POPOVER && !open}
        role="dialog"
        aria-label={t('library.bulk.tagsTitle', { count })}
        onToggle={(event) => {
          const opened = event.newState === 'open'
          setOpen(opened)
          if (opened) field.current?.focus()
        }}
        className="row-menu m-0 w-64 rounded-sm border border-border-strong bg-raised p-2 text-sm text-foreground"
      >
        <div className="flex gap-2">
          <input
            ref={field}
            type="text"
            aria-label={t('library.bulk.newTag')}
            placeholder={t('library.bulk.newTagPlaceholder')}
            className={`${inputClass} min-w-0 flex-1`}
            value={newTag}
            onChange={(event) => setNewTag(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') void add()
            }}
          />
          <Button
            disabled={newTag.trim() === ''}
            aria-describedby={newTag.trim() === '' ? `${id}-hint` : undefined}
            onClick={() => void add()}
          >
            {t('library.bulk.addTag')}
          </Button>
          <span id={`${id}-hint`} hidden>
            {t('library.bulk.tagHint')}
          </span>
        </div>
        {all.length > 0 && (
          <fieldset className="mt-2 flex max-h-60 flex-col overflow-y-auto">
            <legend className="sr-only">{t('library.tags')}</legend>
            {all.map((tag) => (
              <TagBox
                key={tag}
                tag={tag}
                state={stateOf(tag)}
                onChange={(on) => {
                  if (!busy) void onTag(tag, on)
                }}
              />
            ))}
          </fieldset>
        )}
      </div>
    </>
  )
}
