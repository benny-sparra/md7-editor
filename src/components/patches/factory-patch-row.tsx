/** A factory patch in the Synth screen's list. */
import { memo, useState } from 'react'
import { useTranslation } from 'react-i18next'

import type { Dx7Voice } from '@/lib/patches/dx7'
import type { PatchBank } from '@/lib/patches/factory'
import type { JunoPatch } from '@/lib/patches/juno'
import { PATCH_BANK_LABEL_KEYS } from '@/lib/patches/search'
import { factoryPatchWire, silentPatch } from '@/lib/patches/wire'
import type { TagCount } from '@/lib/workspace/tags'
import { tKey } from '@/components/messages'
import type { DetailsTab } from './patch-details'
import { PatchItem } from './patch-item'
import { PatchTagsDialog } from './patch-tags'

/**
 * Memoised: every step of a settings knob changes the patch metadata, and only the row being
 * edited may render for it. So its props are plain values and functions that keep their identity.
 */
export const FactoryPatchRow = memo(function FactoryPatchRow({
  index,
  name,
  bank,
  showBank,
  favourite,
  tags,
  discClicks,
  junoEdit,
  dx7Edit,
  current,
  playing,
  previewNoteId,
  knownTags,
  onPlay,
  onStop,
  onPick,
  onFavourite,
  onSaveTags,
  onTag,
}: {
  index: number
  name: string
  bank: PatchBank
  showBank: boolean
  favourite: boolean
  tags: readonly string[]
  discClicks: number
  /** The user's version of a Juno-106 patch, which is what Play plays. */
  junoEdit: JunoPatch | null
  /** The same for a DX7 patch. */
  dx7Edit: Dx7Voice | null
  /** It's the one shown over the list. */
  current: boolean
  /** Its preview is loading or playing. */
  playing: boolean
  /** The text saying what Play in the browser is. */
  previewNoteId: string
  /** Every tag on a factory patch, for the tag picker to suggest. */
  knownTags: readonly TagCount[]
  onPlay: (index: number, wire: string) => void
  onStop: () => void
  /** Shows the patch over the list, with its editor open on a tab if one is given. */
  onPick: (index: number, tab?: DetailsTab) => void
  onFavourite: (index: number) => Promise<boolean>
  onSaveTags: (index: number, tags: readonly string[]) => Promise<boolean>
  onTag: (index: number, given: string, on: boolean) => Promise<number>
}) {
  const { t } = useTranslation()
  const [tagging, setTagging] = useState(false)
  const silent = silentPatch({ index, bank }, { juno: junoEdit })
  const star = () => void onFavourite(index)
  return (
    <PatchItem
      name={name}
      number={index}
      numberNote={t('patches.discPosition', { count: discClicks })}
      note={tags.join(', ')}
      bank={showBank ? tKey(t, PATCH_BANK_LABEL_KEYS[bank]) : null}
      edited={junoEdit !== null || dx7Edit !== null}
      silent={silent && t(`patches.silent.${silent}`, { name })}
      current={current}
      playing={playing}
      previewNoteId={previewNoteId}
      onPlay={() =>
        onPlay(index, factoryPatchWire({ index, bank }, { juno: junoEdit, dx7: dx7Edit }))
      }
      onStop={onStop}
      onPick={() => onPick(index)}
      favourite={favourite}
      onFavourite={star}
      menu={[
        ...(bank === 'juno106' || bank === 'dx7'
          ? [{ label: t('patches.now.editSound'), onSelect: () => onPick(index, 'settings') }]
          : []),
        { label: t('tagPicker.button'), onSelect: () => setTagging(true) },
        ...(tags.length > 0
          ? [{ label: t('patches.action.clearTags'), onSelect: () => void onSaveTags(index, []) }]
          : []),
        {
          label: favourite ? t('patches.action.unfavourite') : t('patches.action.favourite'),
          onSelect: star,
        },
      ]}
    >
      {tagging && (
        <PatchTagsDialog
          name={name}
          tags={tags}
          known={knownTags}
          onTag={(given, on) => onTag(index, given, on)}
          onClose={() => setTagging(false)}
        />
      )}
    </PatchItem>
  )
})
