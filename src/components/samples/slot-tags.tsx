/**
 * The Tags tab of a slot's edit area (docs/plan/tagging.md §4.1): a New tag field that suggests
 * the Library's tags, over the sample's tags as chips, each with a button to take it off, or a
 * note on what tags are for while it has none. A slot whose file isn't in the
 * Library has no tags, and the tab says why.
 */
import { useTranslation } from 'react-i18next'

import { useSampleTags } from '@/hooks/use-sample-tags'
import { errorMessage } from '@/components/messages'
import { SampleTags } from './sample-tags'
import { TagField } from './tag-field'

function LibraryTags({
  sampleId,
  name,
  onTagged,
}: {
  sampleId: string
  name: string
  onTagged?: (() => void) | undefined
}) {
  const { t } = useTranslation()
  const { state, tag } = useSampleTags(sampleId)
  if (state.status === 'loading') {
    return (
      <p role="status" className="text-sm text-muted-foreground">
        {t('tagPicker.loading')}
      </p>
    )
  }
  if (state.status !== 'ready') {
    return (
      <p role="alert" className="text-sm">
        {state.status === 'missing' ? t('tagPicker.missing') : errorMessage(t, state.error)}
      </p>
    )
  }
  const onTag = async (given: string, on: boolean) => {
    const changed = await tag(given, on)
    onTagged?.()
    return changed
  }
  return (
    <div className="flex flex-1 flex-col gap-2">
      <div className="max-w-md">
        <TagField sample={state.sample} tags={state.tags} onTag={onTag} />
      </div>
      {state.sample.tags.length > 0 ? (
        <SampleTags
          sample={state.sample}
          name={name}
          tags={state.tags}
          onTag={onTag}
          picker={false}
        />
      ) : (
        <div className="flex flex-1 flex-col items-center justify-center rounded-sm bg-raised-hover px-4 py-3 text-center text-sm">
          <p className="text-muted-foreground">{t('tagPicker.noneBody')}</p>
        </div>
      )}
    </div>
  )
}

export function SlotTags({
  sampleId,
  name,
  onTagged,
}: {
  /** The Library sample in the slot, or undefined when its file isn't in the Library. */
  sampleId: string | undefined
  /** The slot's name, for the chips' names. */
  name: string
  /** Called after each change, so lists of samples can catch up. */
  onTagged?: (() => void) | undefined
}) {
  const { t } = useTranslation()
  if (sampleId) {
    return <LibraryTags key={sampleId} sampleId={sampleId} name={name} onTagged={onTagged} />
  }
  return <p className="text-sm text-muted-foreground">{t('tagPicker.notInLibrary')}</p>
}
