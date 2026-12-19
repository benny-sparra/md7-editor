/**
 * One of the user's own patches, copied from a DX7 library, in the Synth screen's list: like a
 * factory patch, but its menu can also rename and remove it. It has no patch number, as it isn't
 * on the MD-7.
 */
import { memo, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { dx7FromHex, type Dx7Voice } from '@/lib/patches/dx7'
import { dx7ToAmy } from '@/lib/patches/dx7-amy'
import type { TagCount } from '@/lib/workspace/tags'
import type { MyPatch } from '@/lib/workspace/types'
import { NameDialog } from '@/components/sets/name-dialog'
import { ConfirmDialog } from '@/components/ui/confirm-dialog'
import type { DetailsTab } from './patch-details'
import { PatchItem } from './patch-item'
import { PatchTagsDialog } from './patch-tags'

/** The store only hands over patches whose hex reads, so the voice is there. */
export const voiceOf = (hex: string): Dx7Voice => dx7FromHex(hex)!

/** The AMY string the browser's synth plays for it. */
export function myPatchWire(patch: MyPatch): string {
  return dx7ToAmy(voiceOf(patch.edit ?? patch.original))
}

/** Memoised, so turning one patch's knob doesn't render the rest. */
export const MyPatchRow = memo(function MyPatchRow({
  patch,
  showBank,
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
  onRename,
  onRemove,
}: {
  patch: MyPatch
  showBank: boolean
  /** It's the one shown over the list. */
  current: boolean
  playing: boolean
  /** The text saying what Play in the browser is. */
  previewNoteId: string
  knownTags: readonly TagCount[]
  onPlay: (id: string, wire: string) => void
  onStop: () => void
  /** Shows the patch over the list, with its editor open on a tab if one is given. */
  onPick: (id: string, tab?: DetailsTab) => void
  onFavourite: (id: string) => Promise<boolean>
  onSaveTags: (id: string, tags: readonly string[]) => Promise<boolean>
  onTag: (id: string, given: string, on: boolean) => Promise<number>
  onRename: (id: string, name: string) => Promise<boolean>
  onRemove: (id: string) => void
}) {
  const { t } = useTranslation()
  const { id, name, tags, favourite } = patch
  const [asking, setAsking] = useState<'tags' | 'rename' | 'remove' | null>(null)
  const star = () => void onFavourite(id)
  return (
    <PatchItem
      name={name}
      number={null}
      numberNote={t('patches.mine.noNumber')}
      note={tags.join(', ')}
      bank={showBank ? t('patches.bank.mine') : null}
      edited={patch.edit !== undefined}
      current={current}
      playing={playing}
      previewNoteId={previewNoteId}
      onPlay={() => onPlay(id, myPatchWire(patch))}
      onStop={onStop}
      onPick={() => onPick(id)}
      favourite={favourite}
      onFavourite={star}
      menu={[
        { label: t('patches.now.editSound'), onSelect: () => onPick(id, 'settings') },
        { label: t('tagPicker.button'), onSelect: () => setAsking('tags') },
        ...(tags.length > 0
          ? [{ label: t('patches.action.clearTags'), onSelect: () => void onSaveTags(id, []) }]
          : []),
        {
          label: favourite ? t('patches.action.unfavourite') : t('patches.action.favourite'),
          onSelect: star,
        },
        { label: t('patches.mine.rename'), onSelect: () => setAsking('rename') },
        { label: t('patches.mine.remove'), onSelect: () => setAsking('remove'), danger: true },
      ]}
    >
      {asking === 'tags' && (
        <PatchTagsDialog
          name={name}
          tags={tags}
          known={knownTags}
          onTag={(given, on) => onTag(id, given, on)}
          onClose={() => setAsking(null)}
        />
      )}
      {asking === 'rename' && (
        <NameDialog
          title={t('patches.mine.renameTitle', { name })}
          initial={name}
          onSave={(next) => {
            setAsking(null)
            void onRename(id, next)
          }}
          onCancel={() => setAsking(null)}
        />
      )}
      <ConfirmDialog
        open={asking === 'remove'}
        title={t('patches.mine.removeTitle', { name })}
        confirmLabel={t('patches.mine.removeConfirm')}
        closeLabel={t('common.close')}
        onCancel={() => setAsking(null)}
        onConfirm={() => {
          setAsking(null)
          onRemove(id)
        }}
      >
        {t('patches.mine.removeBody')}
      </ConfirmDialog>
    </PatchItem>
  )
})
