/**
 * One Library sample's tags as chips, each with a button to take it off, and a field to add one.
 * The take-off buttons are one tab stop, moved with the arrow keys, `Home` and `End`; after a
 * removal, focus moves to the button of the tag that took its place.
 */
import { X } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { useRovingFocus } from '@/hooks/use-roving-focus'
import { tagKey } from '@/lib/workspace/samples-shared'
import type { LibrarySample } from '@/lib/workspace/types'
import { inputClass } from '@/components/ui/controls'
import { cn } from '@/lib/utils'

export function SampleTags({
  sample,
  onTag,
}: {
  sample: LibrarySample
  onTag: (tag: string, on: boolean) => Promise<unknown>
}) {
  const { t } = useTranslation()
  const [newTag, setNewTag] = useState('')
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
          aria-label={t('library.tagsOf', { name: sample.name })}
          className="flex flex-wrap items-center gap-1.5"
        >
          {sample.tags.map((tag, index) => {
            const item = roving.item(index)
            return (
              <li
                key={tagKey(tag)}
                className="inline-flex items-center gap-1 rounded-full bg-raised py-0.5 pr-1 pl-2.5 text-xs text-heading"
              >
                {tag}
                <button
                  ref={item.ref}
                  type="button"
                  tabIndex={item.tabIndex}
                  aria-label={t('library.untagOne', { tag, name: sample.name })}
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
      <input
        type="text"
        aria-label={t('library.tagOne', { name: sample.name })}
        placeholder={t('library.addTagPlaceholder')}
        className={cn(inputClass, 'w-32')}
        value={newTag}
        onChange={(event) => setNewTag(event.target.value)}
        onKeyDown={(event) => {
          if (event.key !== 'Enter' || !newTag.trim()) return
          void onTag(newTag, true)
          setNewTag('')
        }}
      />
    </div>
  )
}
