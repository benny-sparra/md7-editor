/**
 * A patch's tags, edited as a sample's are and suggesting the tags already on patches: shown in the
 * chosen patch's panel (`PatchTags`), with the tag picker in a dialog (`PatchTagsDialog`) that Tags…
 * in a patch's row menu opens too.
 */
import { Plus } from 'lucide-react'
import { useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'

import type { TagCount } from '@/lib/workspace/tags'
import { RemovableTags } from '@/components/samples/removable-tags'
import { TagPicker, type TagReport } from '@/components/samples/tags-popover'
import { Dialog } from '@/components/ui/dialog'

interface PatchTagsProps {
  name: string
  /** The patch's tags. */
  tags: readonly string[]
  /** Every tag on patches of its kind, to suggest. */
  known: readonly TagCount[]
  /** Puts each tag in `given` on the patch or takes it off; resolves to 1 if it changed. */
  onTag: (given: string, on: boolean) => Promise<number>
}

/** What the picker says after a change, naming the patch. */
function useReport(name: string): TagReport {
  const { t } = useTranslation()
  return (tag, on, count) =>
    count === 0
      ? t(on ? 'patches.alreadyTagged' : 'patches.notTagged', { tag, name })
      : t(on ? 'patches.tagged' : 'patches.untagged', { tag, name })
}

/** In the chosen patch's panel: its tags as chips, and a small button that opens the tag picker. */
export function PatchTags(props: PatchTagsProps) {
  const { name, tags, onTag } = props
  const { t } = useTranslation()
  const [picking, setPicking] = useState(false)
  return (
    <>
      <RemovableTags
        tags={tags}
        label={t('patches.tagsFor', { name })}
        removeLabel={(tag) => t('patches.untagOne', { tag, name })}
        onRemove={(tag) => void onTag(tag, false)}
      />
      <button
        type="button"
        aria-haspopup="dialog"
        aria-label={t('patches.now.tagPatch', { name })}
        onClick={() => setPicking(true)}
        className="inline-flex min-h-6 items-center gap-1 rounded-full border border-dashed border-field-edge px-2 text-xs text-muted-foreground hover:text-foreground"
      >
        <Plus size={12} aria-hidden />
        {t('patches.now.tag')}
      </button>
      {picking && <PatchTagsDialog {...props} onClose={() => setPicking(false)} />}
    </>
  )
}

export function PatchTagsDialog({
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
          onTag={onTag}
          field={field}
          report={report}
        />
      </div>
    </Dialog>
  )
}
