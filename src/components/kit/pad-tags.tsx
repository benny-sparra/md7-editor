/** The tags of the Library sample on the chosen pad, edited as a patch's are. */
import { useSampleTags } from '@/hooks/use-sample-tags'
import { PatchTags } from '@/components/patches/patch-tags'

export function PadTags({
  sampleId,
  name,
  onTagged,
}: {
  sampleId: string
  name: string
  /** Called after each change, so the tag filter can catch up. */
  onTagged: () => void
}) {
  const { state, tag } = useSampleTags(sampleId)
  if (state.status !== 'ready') return null
  return (
    <PatchTags
      name={name}
      tags={state.sample.tags}
      known={state.tags}
      onTag={async (given, on) => {
        const changed = await tag(given, on)
        onTagged()
        return changed
      }}
    />
  )
}
