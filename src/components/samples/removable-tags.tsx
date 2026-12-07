/**
 * Tags as chips, each with a button to take it off: a Library sample's (`SampleTags`) and a
 * patch's. A long tag is cut short with an ellipsis; the whole of it is in the title and the text.
 * The take-off buttons are one tab stop, moved with the arrow keys, `Home` and `End`; after a
 * removal, focus moves to the button of the tag that took its place.
 */
import { X } from 'lucide-react'
import { useEffect, useState } from 'react'

import { useRovingFocus } from '@/hooks/use-roving-focus'
import { cn } from '@/lib/utils'
import { tagKey } from '@/lib/workspace/samples-shared'

export function RemovableTags({
  tags,
  label,
  removeLabel,
  onRemove,
  className,
}: {
  tags: readonly string[]
  /** The list's accessible name, such as "Tags on KICK". */
  label: string
  /** The take-off button's accessible name for `tag`. */
  removeLabel: (tag: string) => string
  onRemove: (tag: string) => void
  className?: string
}) {
  const roving = useRovingFocus(tags.length)
  // The place of a tag just removed and the tags it was removed from, to focus what took its
  // place once the list has caught up.
  const [refocus, setRefocus] = useState<{ index: number; from: readonly string[] } | null>(null)

  useEffect(() => {
    if (!refocus || refocus.from === tags) return
    if (tags.length > 0) roving.focus(Math.min(refocus.index, tags.length - 1))
    setRefocus(null)
  }, [refocus, roving, tags])

  if (tags.length === 0) return null
  return (
    <ul aria-label={label} className={cn('flex flex-wrap items-center gap-1.5', className)}>
      {tags.map((tag, index) => {
        const item = roving.item(index)
        return (
          <li
            key={tagKey(tag)}
            className="inline-flex min-w-0 items-center gap-1 rounded-full border border-border py-0.5 pr-1 pl-2.5 text-xs text-heading"
          >
            <span className="max-w-48 truncate" title={tag}>
              {tag}
            </span>
            <button
              ref={item.ref}
              type="button"
              tabIndex={item.tabIndex}
              aria-label={removeLabel(tag)}
              onFocus={item.onFocus}
              onKeyDown={item.onKeyDown}
              onClick={() => {
                setRefocus({ index, from: tags })
                onRemove(tag)
              }}
              className="rounded-full p-0.5 text-muted-foreground hover:bg-raised-hover hover:text-foreground"
            >
              <X size={12} aria-hidden />
            </button>
          </li>
        )
      })}
    </ul>
  )
}
