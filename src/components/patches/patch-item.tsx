/**
 * One patch in the Synth screen's list, whichever bank it's in: Play, its number, its name, which
 * shows it in the panel over the list, its tags, bank, star and menu.
 */
import { Star } from 'lucide-react'
import { useId, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'

import { cn } from '@/lib/utils'
import { AuditionButton } from '@/components/samples/audition-button'
import { Button } from '@/components/ui/controls'
import { RowMenu, type RowMenuItem } from '@/components/ui/row-menu'

/** A word on a patch's state, such as Edited. */
function Marker({ children }: { children: ReactNode }) {
  return (
    <span className="shrink-0 rounded-xs border border-border-strong px-1 font-display text-[10px] tracking-[0.14em] text-muted-foreground uppercase">
      {children}
    </span>
  )
}

export function PatchItem({
  name,
  number,
  numberNote,
  note,
  bank,
  edited = false,
  silent = null,
  current,
  playing,
  previewNoteId,
  onPlay,
  onStop,
  onPick,
  favourite,
  onFavourite,
  menu,
  children,
}: {
  name: string
  /** Its number on the MD-7, or null if it isn't on it. */
  number: number | null
  /** What the number means: where the disc finds it, or why there is none. */
  numberNote: string
  /** Its tags, or a user patch's file. */
  note: string
  /** The bank's name, while the list shows them all. */
  bank: string | null
  edited?: boolean
  /** Why it makes no sound, if it doesn't. */
  silent?: string | null
  /** It's the one shown over the list. */
  current: boolean
  playing: boolean
  previewNoteId?: string
  onPlay: () => void
  onStop: () => void
  onPick: () => void
  favourite: boolean
  onFavourite: () => void
  menu: RowMenuItem[]
  /** Its dialogs. */
  children?: ReactNode
}) {
  const { t } = useTranslation()
  const silentId = useId()
  return (
    <li
      className={cn(
        'flex min-w-0 items-center gap-2 rounded-sm border px-2 py-1 text-sm transition-colors',
        current
          ? 'border-accent bg-tone-patches-wash'
          : 'border-border bg-surface hover:border-border-strong',
      )}
    >
      <AuditionButton
        playing={playing}
        label={t('patches.preview', { name })}
        // Still a Stop if an edit silences a patch that's playing.
        disabled={silent !== null && !playing}
        describedBy={silent ? silentId : previewNoteId}
        onPlay={onPlay}
        onStop={onStop}
      />
      {silent && (
        <span id={silentId} hidden>
          {silent}
        </span>
      )}
      <span
        title={numberNote}
        className={cn(
          'w-8 shrink-0 text-right font-mono',
          number === null ? 'text-muted-foreground' : 'text-glow',
        )}
      >
        <span aria-hidden={number === null}>{number ?? '–'}</span>
        <span className="sr-only">{numberNote}</span>
      </span>
      <button
        type="button"
        aria-current={current || undefined}
        title={name}
        onClick={onPick}
        className="min-w-0 flex-1 cursor-pointer truncate rounded-xs py-1 text-left text-heading underline-offset-2 hover:underline"
      >
        {name}
      </button>
      {edited && <Marker>{t('patches.edited')}</Marker>}
      {silent && <Marker>{t('patches.silent.marker')}</Marker>}
      {note && (
        <span
          title={note}
          className="hidden max-w-[35%] truncate text-xs text-muted-foreground sm:block"
        >
          {note}
        </span>
      )}
      {bank && (
        <span className="hidden shrink-0 text-xs text-muted-foreground sm:block">{bank}</span>
      )}
      <span className="flex shrink-0 items-center">
        <Button
          variant="quiet"
          className="px-1.5"
          aria-pressed={favourite}
          aria-label={t('patches.favourite', { name })}
          icon={
            <Star
              size={16}
              aria-hidden
              className={favourite ? 'fill-glow text-glow' : 'text-muted-foreground'}
            />
          }
          onClick={onFavourite}
        />
        <RowMenu label={t('patches.menu', { name })} items={menu} />
      </span>
      {children}
    </li>
  )
}
