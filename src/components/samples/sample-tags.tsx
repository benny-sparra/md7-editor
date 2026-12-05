/**
 * One Library sample's tags as chips, each with a button to take it off, and a field to add one.
 * The take-off buttons are one tab stop, moved with the arrow keys, `Home` and `End`.
 */
import { X } from 'lucide-react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'

import type { LibrarySample } from '@/lib/workspace/types'
import { inputClass } from '@/components/ui/controls'
import { useRoving } from '@/components/ui/use-roving'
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
  const { itemProps, onKeyDown } = useRoving(sample.tags.length)

  return (
    <div className="flex min-w-0 flex-wrap items-center gap-1.5">
      {sample.tags.length > 0 && (
        <ul
          aria-label={t('library.tagsOf', { name: sample.name })}
          data-roving-group
          className="flex flex-wrap items-center gap-1.5"
        >
          {sample.tags.map((tag, index) => (
            <li
              key={tag}
              className="inline-flex items-center gap-1 rounded-full bg-raised py-0.5 pr-1 pl-2.5 text-xs text-heading"
            >
              {tag}
              <button
                type="button"
                aria-label={t('library.untagOne', { tag, name: sample.name })}
                onClick={() => void onTag(tag, false)}
                onKeyDown={onKeyDown}
                className="rounded-full p-0.5 text-muted-foreground hover:bg-raised-hover hover:text-foreground"
                {...itemProps(index)}
              >
                <X size={12} aria-hidden />
              </button>
            </li>
          ))}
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
