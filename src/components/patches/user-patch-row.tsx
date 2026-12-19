/** A user patch (258–359): a WAV slot the MD-7 lists after the factory patches (ref 05 §2.1). */
import { memo } from 'react'
import { useTranslation } from 'react-i18next'

import type { SlotsState } from '@/hooks/use-slots'
import type { SlotNumber } from '@/lib/card/types'
import type { DetailsTab } from './patch-details'
import { PatchItem } from './patch-item'

type SlotRow = SlotsState['rows'][number]
export type FilledSlotRow = SlotRow & { record: NonNullable<SlotRow['record']> }

/** Memoised, so turning a factory patch's knob doesn't render these too. */
export const UserPatchRow = memo(function UserPatchRow({
  row,
  showBank,
  discClicks,
  current,
  playing,
  onPlay,
  onStop,
  onPick,
  onFavourite,
}: {
  row: FilledSlotRow
  showBank: boolean
  discClicks: number
  /** It's the one shown over the list. */
  current: boolean
  playing: boolean
  onPlay: (row: FilledSlotRow) => void
  onStop: () => void
  /** Shows the patch over the list, with the sample editor open if a tab is given. */
  onPick: (slot: SlotNumber, tab?: DetailsTab) => void
  onFavourite: (slot: SlotNumber) => Promise<boolean>
}) {
  const { t } = useTranslation()
  const { slot, record, favourite } = row
  const name = row.displayName ?? record.file
  const star = () => void onFavourite(slot)
  return (
    <PatchItem
      name={name}
      number={slot}
      numberNote={t('patches.discPosition', { count: discClicks })}
      note={record.file === name ? '' : record.file}
      bank={showBank ? t('patches.bank.user') : null}
      current={current}
      playing={playing}
      onPlay={() => onPlay(row)}
      onStop={onStop}
      onPick={() => onPick(slot)}
      favourite={favourite}
      onFavourite={star}
      menu={[
        { label: t('patches.action.editSample'), onSelect: () => onPick(slot, 'settings') },
        {
          label: favourite ? t('patches.action.unfavourite') : t('patches.action.favourite'),
          onSelect: star,
        },
      ]}
    />
  )
})
