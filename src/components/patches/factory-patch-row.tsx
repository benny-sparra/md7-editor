/** A factory patch in the Synth screen's list. */
import { memo } from 'react'
import { useTranslation } from 'react-i18next'

import type { Dx7Voice } from '@/lib/patches/dx7'
import { FACTORY_PATCHES, type PatchBank } from '@/lib/patches/factory'
import type { JunoPatch } from '@/lib/patches/juno'
import { PATCH_BANK_LABEL_KEYS } from '@/lib/patches/search'
import { factoryPatchWire, silentPatch } from '@/lib/patches/wire'
import { tKey } from '@/components/messages'
import { PatchItem } from './patch-item'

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
  onPlay,
  onStop,
  onPick,
  onOpen,
  onFavourite,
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
  onPlay: (index: number, wire: string) => void
  onStop: () => void
  /** Shows the patch over the list. */
  onPick: (index: number) => void
  /** Opens its editor, for a patch with settings. */
  onOpen: ((index: number) => void) | undefined
  onFavourite: (index: number) => Promise<boolean>
}) {
  const { t } = useTranslation()
  const silent = silentPatch({ index, bank }, { juno: junoEdit })
  return (
    <PatchItem
      name={name}
      number={index}
      numberNote={t('patches.discPosition', { count: discClicks })}
      note={tags.join(', ')}
      bank={showBank ? tKey(t, PATCH_BANK_LABEL_KEYS[bank]) : null}
      edited={junoEdit !== null || dx7Edit !== null || name !== FACTORY_PATCHES[index].name}
      silent={silent && t(`patches.silent.${silent}`, { name })}
      current={current}
      playing={playing}
      previewNoteId={previewNoteId}
      onPlay={() =>
        onPlay(index, factoryPatchWire({ index, bank }, { juno: junoEdit, dx7: dx7Edit }))
      }
      onStop={onStop}
      onPick={() => onPick(index)}
      onOpen={onOpen && (() => onOpen(index))}
      favourite={favourite}
      onFavourite={() => void onFavourite(index)}
    />
  )
})
