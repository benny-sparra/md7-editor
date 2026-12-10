/** A user patch (258–359): a WAV slot the MD-7 lists after the factory patches (ref 05 §2.1). */
import { Star } from 'lucide-react'
import { Fragment, memo, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'

import type { AuditionActions } from '@/hooks/use-audition'
import type { SlotsState } from '@/hooks/use-slots'
import type { AudioSource } from '@/hooks/use-set'
import type { SlotNumber } from '@/lib/card/types'
import { cn } from '@/lib/utils'
import { AuditionButton } from '@/components/samples/audition-button'
import { Button } from '@/components/ui/controls'
import { RowMenu } from '@/components/ui/row-menu'

type SlotRow = SlotsState['rows'][number]

interface UserPatchRowProps {
  row: SlotRow & { record: NonNullable<SlotRow['record']> }
  showBank: boolean
  /** Columns in the table, so the editor can span them all. */
  columns: number
  discClicks: number
  store: AudioSource | null
  playing: boolean
  audition: AuditionActions
  foldId: string
  /** The sample editor, folded out beneath the row while open. */
  editor: ReactNode | null
  onEdit: (slot: SlotNumber, open: boolean) => void
  onFavourite: (slot: SlotNumber) => Promise<boolean>
}

/** Memoised, so turning a factory patch's knob doesn't render these too. */
export const UserPatchRow = memo(function UserPatchRow({
  row,
  showBank,
  columns,
  discClicks,
  store,
  playing,
  audition,
  foldId,
  editor,
  onEdit,
  onFavourite,
}: UserPatchRowProps) {
  const { t } = useTranslation()
  const { slot, record } = row
  const name = row.displayName ?? record.file
  const open = editor !== null
  const edit = () => onEdit(slot, open)
  const star = () => void onFavourite(slot)
  return (
    <Fragment>
      <tr
        data-slot={slot}
        className={cn(
          'transition-colors',
          playing ? 'bg-accent/10' : open ? 'bg-tone-samples-wash' : 'hover:bg-surface',
        )}
      >
        <td className="px-2 py-1">
          <Button
            variant="quiet"
            className="px-1.5"
            aria-pressed={row.favourite}
            aria-label={t('patches.favourite', { name })}
            icon={
              <Star
                size={16}
                aria-hidden
                className={row.favourite ? 'fill-glow text-glow' : 'text-muted-foreground'}
              />
            }
            onClick={star}
          />
        </td>
        <td className="px-2 py-1">
          <AuditionButton
            playing={playing}
            label={t('patches.preview', { name })}
            onPlay={() => store && void audition.playSlot(store, record)}
            onStop={audition.stop}
          />
        </td>
        <th scope="row" className="px-2 py-1.5 font-mono text-base font-normal text-glow">
          <span title={t('patches.discPosition', { count: discClicks })}>{slot}</span>
          <span className="sr-only">{t('patches.discPosition', { count: discClicks })}</span>
        </th>
        <td className="max-w-0 px-2 py-1.5">
          <button
            type="button"
            aria-label={t('patches.editSample', { name, index: slot })}
            aria-expanded={open}
            aria-controls={open ? `${foldId}-${slot}` : undefined}
            onClick={edit}
            className="block max-w-full cursor-pointer truncate rounded-xs text-left text-heading underline-offset-2 hover:underline"
          >
            {name}
          </button>
          <span
            className="block truncate font-mono text-xs text-muted-foreground"
            title={record.file}
          >
            {record.file}
          </span>
        </td>
        {showBank && (
          <td className="px-2 py-1.5 text-xs whitespace-nowrap text-muted-foreground">
            {t('patches.bank.user')}
          </td>
        )}
        <td className="px-2 py-1 text-right">
          <RowMenu
            label={t('patches.menu', { name })}
            items={[
              { label: t('patches.action.editSample'), onSelect: edit },
              {
                label: row.favourite
                  ? t('patches.action.unfavourite')
                  : t('patches.action.favourite'),
                onSelect: star,
              },
            ]}
          />
        </td>
      </tr>
      {editor && (
        <tr id={`${foldId}-${slot}`} className="bg-tone-samples-wash">
          <td colSpan={columns} className="px-2 pt-1 pb-3">
            {editor}
          </td>
        </tr>
      )}
    </Fragment>
  )
})
