/**
 * A factory patch's tags, edited as a sample's are and suggesting the tags already on patches: the
 * Tags tab of its details (`PatchTags`, like a slot's Tags tab) and the tag picker in a dialog
 * from Tags… in its row menu (`PatchTagsDialog`).
 */
import { useRef } from 'react'
import { useTranslation } from 'react-i18next'

import type { TagCount } from '@/lib/workspace/tags'
import { RemovableTags } from '@/components/samples/removable-tags'
import { TagField } from '@/components/samples/tag-field'
import { TagPicker, type TagReport } from '@/components/samples/tags-popover'
import { Dialog } from '@/components/ui/dialog'

/** Puts each tag in `given` on patch `index` or takes it off; resolves to 1 if it changed. */
type PatchTagAction = (index: number, given: string, on: boolean) => Promise<number>

interface PatchTagsProps {
  index: number
  name: string
  /** The patch's tags. */
  tags: readonly string[]
  /** Every tag on a factory patch, to suggest. */
  known: readonly TagCount[]
  onTag: PatchTagAction
}

/** What the picker and field say after a change, naming the patch. */
function useReport(name: string): TagReport {
  const { t } = useTranslation()
  return (tag, on, count) =>
    count === 0
      ? t(on ? 'patches.alreadyTagged' : 'patches.notTagged', { tag, name })
      : t(on ? 'patches.tagged' : 'patches.untagged', { tag, name })
}

/** The Tags tab: a New tag field over the patch's tags as chips, or a note while it has none. */
export function PatchTags({ index, name, tags, known, onTag }: PatchTagsProps) {
  const { t } = useTranslation()
  const report = useReport(name)
  return (
    <div className="flex flex-1 flex-col gap-2">
      <div className="max-w-md">
        <TagField
          sample={{ tags: [...tags] }}
          tags={known}
          onTag={(given, on) => onTag(index, given, on)}
          report={report}
          suggestions={t('patches.tagSuggestions')}
        />
      </div>
      {tags.length > 0 ? (
        <RemovableTags
          tags={tags}
          label={t('patches.tagsFor', { name })}
          removeLabel={(tag) => t('patches.untagOne', { tag, name })}
          onRemove={(tag) => void onTag(index, tag, false)}
        />
      ) : (
        <div className="flex flex-1 flex-col items-center justify-center rounded-sm bg-raised-hover px-4 py-3 text-center text-sm">
          <p className="text-muted-foreground">{t('patches.tagsNone')}</p>
        </div>
      )}
    </div>
  )
}

export function PatchTagsDialog({
  index,
  name,
  tags,
  known,
  onTag,
  onClose,
}: PatchTagsProps & { onClose: () => void }) {
  const { t } = useTranslation()
  const field = useRef<HTMLInputElement>(null)
  const report = useReport(name)
  return (
    <Dialog
      title={t('tagPicker.title', { name })}
      onClose={onClose}
      lightDismiss
      initialFocus={field}
      className="w-[min(22rem,calc(100vw-1rem))]"
    >
      <div className="p-4">
        <TagPicker
          targets={[{ tags: [...tags] }]}
          tags={known}
          onTag={(given, on) => onTag(index, given, on)}
          field={field}
          report={report}
        />
      </div>
    </Dialog>
  )
}
