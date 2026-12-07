/**
 * One Library sample's tags as chips, each with a button to take it off (`RemovableTags`), and
 * Tags… to add more. Used in the Library's detail pane and a slot's Tags tab.
 */
import { useTranslation } from 'react-i18next'

import type { LibrarySample } from '@/lib/workspace/types'
import type { TagCount } from '@/lib/workspace/tags'
import { RemovableTags } from './removable-tags'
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
  return (
    <div className="flex min-w-0 flex-wrap items-center gap-1.5">
      <RemovableTags
        tags={sample.tags}
        label={t('library.tagsOf', { name })}
        removeLabel={(tag) => t('library.untagOne', { tag, name })}
        onRemove={(tag) => void onTag(tag, false)}
      />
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
