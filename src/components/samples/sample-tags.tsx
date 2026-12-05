/**
 * A Library sample's tags as chips, each with a button that takes the tag off that sample. The
 * remove buttons are one tab stop, moved with the arrow keys, Home and End; after a removal, focus
 * moves to the next tag's button.
 */
import { X } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { useRovingFocus } from '@/hooks/use-roving-focus'
import { tagKey } from '@/lib/workspace/samples-shared'
import type { LibrarySample } from '@/lib/workspace/types'

interface SampleTagsProps {
  sample: LibrarySample
  onRemove: (tag: string) => Promise<unknown> | void
}

export function SampleTags({ sample, onRemove }: SampleTagsProps) {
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

  if (sample.tags.length === 0) return <>{t('library.noTags')}</>

  return (
    <ul aria-label={t('library.tags')} className="flex flex-wrap gap-1.5">
      {sample.tags.map((tag, index) => {
        const item = roving.item(index)
        return (
          <li
            key={tagKey(tag)}
            className="inline-flex items-center rounded-sm border border-field-edge bg-background text-xs has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-glow"
          >
            <span className="py-0.5 pr-1 pl-2">{tag}</span>
            <button
              ref={item.ref}
              type="button"
              tabIndex={item.tabIndex}
              aria-label={t('library.removeTag', { tag, name: sample.name })}
              className="inline-flex items-center self-stretch rounded-r-sm px-1 text-muted-foreground hover:bg-raised hover:text-foreground focus-visible:outline-none"
              onFocus={item.onFocus}
              onKeyDown={item.onKeyDown}
              onClick={() => {
                setRefocus({ index, from: sample.tags })
                void onRemove(tag)
              }}
            >
              <X size={12} aria-hidden />
            </button>
          </li>
        )
      })}
    </ul>
  )
}
