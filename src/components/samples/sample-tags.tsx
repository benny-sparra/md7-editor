/**
 * One Library sample's tags as chips, each with a button to take it off, and Tags… to add more.
 * Used in the Library's detail pane and a slot's Tags tab. A long tag is cut short with an
 * ellipsis.
 * The take-off buttons are one tab stop, moved with the arrow keys, `Home` and `End`; after a
 * removal, focus moves to the button of the tag that took its place.
 */
import { X } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { useRovingFocus } from '@/hooks/use-roving-focus'
import { tagKey } from '@/lib/workspace/samples-shared'
import type { LibrarySample } from '@/lib/workspace/types'
import type { TagCount } from '@/lib/workspace/tags'
import { TagsPopover, type TagAction } from './tags-popover'

export function SampleTags({
  sample,
  name = sample.name,
  tags,
  onTag,
  picker = true,
}: {
  sample: LibrarySample
  /** What to call the sample in names and titles; its Library name by default. */
  name?: string
  /** Every tag in the Library, for the picker. */
  tags: readonly TagCount[]
  onTag: TagAction
  /** False where the tag picker is already shown beside the chips. */
  picker?: boolean
}) {
  const { t } = useTranslation()
  const roving = useRovingFocus(sample.tags.length)
  // The place of a tag just removed and the tags it was removed from, to focus what took its
  // place once the list has caught up.
  const [refocus, setRefocus] = useState<{ index: number; from: readonly string[] } | null>(null)

  useEffect(() => {
    if (!refocus || refocus.from === sample.tags) return
    if (sample.tags.length > 0) roving.focus(refocus.index)
    setRefocus(null)
  }, [refocus, roving, sample.tags])

  return (
    <div className="flex min-w-0 flex-wrap items-center gap-1.5">
      {sample.tags.length > 0 && (
        <ul
          aria-label={t('library.tagsOf', { name })}
          className="flex flex-wrap items-center gap-1.5"
        >
          {sample.tags.map((tag, index) => {
            const item = roving.item(index)
            return (
              <li
                key={tagKey(tag)}
                className="inline-flex min-w-0 items-center gap-1 rounded-full border border-border py-0.5 pr-1 pl-2.5 text-xs text-heading"
              >
                {/* A long tag is cut short; the whole of it is in the title and the text. */}
                <span className="max-w-48 truncate" title={tag}>
                  {tag}
                </span>
                <button
                  ref={item.ref}
                  type="button"
                  tabIndex={item.tabIndex}
                  aria-label={t('library.untagOne', { tag, name })}
                  onFocus={item.onFocus}
                  onKeyDown={item.onKeyDown}
                  onClick={() => {
                    setRefocus({ index, from: sample.tags })
                    void onTag(tag, false)
                  }}
                  className="rounded-full p-0.5 text-muted-foreground hover:bg-raised-hover hover:text-foreground"
                >
                  <X size={12} aria-hidden />
                </button>
              </li>
            )
          })}
        </ul>
      )}
      {picker && (
        <TagsPopover
          targets={[sample]}
          tags={tags}
          onTag={onTag}
          label={t('tagPicker.title', { name })}
        />
      )}
    </div>
  )
}
