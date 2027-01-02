/** A user patch (258–359): a WAV slot the MD-7 lists after the factory patches (ref 05 §2.1). */
import { memo } from 'react'
import { useTranslation } from 'react-i18next'

import type { SlotsState } from '@/hooks/use-slots'
import type { SlotNumber } from '@/lib/card/types'
import { PatchItem } from './patch-item'

type SlotRow = SlotsState['rows'][number]
export type FilledSlotRow = SlotRow & { record: NonNullable<SlotRow['record']> }

/** Memoised, so turning a factory patch's knob doesn't render these too. */
export const UserPatchRow = memo(function UserPatchRow({
  row,
  tags,
  showBank,
  discClicks,
  current,
  playing,
  onPlay,
  onStop,
  onPick,
  onOpen,
  onFavourite,
}: {
  row: FilledSlotRow
  /** Its sample's tags in the Library. */
  tags: readonly string[]
  showBank: boolean
  discClicks: number
  /** It's the one shown over the list. */
  current: boolean
  playing: boolean
  onPlay: (row: FilledSlotRow) => void
  onStop: () => void
  /** Shows the patch over the list. */
  onPick: (slot: SlotNumber) => void
  /** Opens its sample's editor. */
  onOpen: (slot: SlotNumber) => void
  onFavourite: (slot: SlotNumber) => Promise<boolean>
}) {
  const { t } = useTranslation()
  const { slot, record, favourite } = row
  const name = row.displayName ?? record.file
  return (
    <PatchItem
      name={name}
      number={slot}
      numberNote={t('patches.discPosition', { count: discClicks })}
      note={[...(record.file === name ? [] : [record.file]), ...tags].join(', ')}
      bank={showBank ? t('patches.bank.user') : null}
      current={current}
      playing={playing}
      onPlay={() => onPlay(row)}
      onStop={onStop}
      onPick={() => onPick(slot)}
      onOpen={() => onOpen(slot)}
      favourite={favourite}
      onFavourite={() => void onFavourite(slot)}
    />
  )
})
