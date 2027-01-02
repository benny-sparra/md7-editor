/**
 * One patch in the Synth screen's list, whichever bank it's in: Play, its number, its name, which
 * shows it in the panel over the list or, double-clicked, opens its editor, its tags, bank and star.
 */
import { Star } from 'lucide-react'
import { useId, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'

import { cn } from '@/lib/utils'
import { AuditionButton } from '@/components/samples/audition-button'
import { Button } from '@/components/ui/controls'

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
  onOpen,
  favourite,
  onFavourite,
}: {
  name: string
  /** Its number on the MD-7. */
  number: number
  /** What the number means: where the disc finds it. */
  numberNote: string
  /** Its tags, after a user patch's file. */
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
  /** Opens its editor, if it has one: the quick way to the panel's Edit. */
  onOpen?: (() => void) | undefined
  favourite: boolean
  onFavourite: () => void
}) {
  const { t } = useTranslation()
  const silentId = useId()
  return (
    <li
      data-current={current || undefined}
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
      <span title={numberNote} className="w-8 shrink-0 text-right font-mono text-glow">
        {number}
        <span className="sr-only">{numberNote}</span>
      </span>
      <button
        type="button"
        aria-current={current || undefined}
        title={name}
        onClick={onPick}
        onDoubleClick={onOpen}
        className="flex min-w-0 flex-1 cursor-pointer rounded-xs py-1 text-left text-heading underline-offset-2 hover:underline"
      >
        {/* As wide as the name, so it keeps its shape on the way to the editor. */}
        <span className="truncate">{name}</span>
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
    </li>
  )
}
