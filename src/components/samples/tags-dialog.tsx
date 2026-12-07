/**
 * The tag picker as a dialog, opened by Tags… in a slot's menu or a kit key's menu
 * (docs/plan/tagging.md §4.1). It tags the Library sample behind the slot or key, so every Set
 * that uses the sample sees the change.
 */
import { useEffect, useRef } from 'react'
import { useTranslation } from 'react-i18next'

import { useSampleTags } from '@/hooks/use-sample-tags'
import { errorMessage } from '@/components/messages'
import { Dialog } from '@/components/ui/dialog'
import { TagPicker } from './tags-popover'

export function TagsDialog({
  sampleId,
  name,
  onClose,
}: {
  sampleId: string
  /** The name the slot or key shows, for the title. */
  name: string
  onClose: () => void
}) {
  const { t } = useTranslation()
  const { state, tag } = useSampleTags(sampleId)
  const field = useRef<HTMLInputElement>(null)
  const ready = state.status === 'ready'

  // The field only appears once the sample has loaded, after the dialog took its first focus.
  useEffect(() => {
    if (ready) field.current?.focus()
  }, [ready])

  return (
    <Dialog
      title={t('tagPicker.title', { name })}
      onClose={onClose}
      lightDismiss
      initialFocus="close"
      className="w-[min(22rem,calc(100vw-1rem))]"
    >
      <div className="flex flex-col gap-3 p-4">
        {state.status === 'loading' && (
          <p role="status" className="text-sm text-muted-foreground">
            {t('tagPicker.loading')}
          </p>
        )}
        {state.status === 'missing' && (
          <p role="alert" className="text-sm">
            {t('tagPicker.missing')}
          </p>
        )}
        {state.status === 'error' && (
          <p role="alert" className="text-sm">
            {errorMessage(t, state.error)}
          </p>
        )}
        {state.status === 'ready' && (
          <TagPicker targets={[state.sample]} tags={state.tags} onTag={tag} field={field} />
        )}
      </div>
    </Dialog>
  )
}
