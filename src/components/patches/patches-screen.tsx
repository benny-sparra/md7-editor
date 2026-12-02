/** F4: the 258 factory patches with search, bank filter, favourites and notes (§7). */
import { NotebookPen, Send, Star } from 'lucide-react'
import { useId, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { usePatches } from '@/hooks/use-patches'
import type { PatchBank } from '@/lib/patches/factory'
import { PATCH_BANK_LABEL_KEYS } from '@/lib/patches/search'
import { cn } from '@/lib/utils'
import { FirmwareNote } from '@/components/gated/firmware-note'
import { errorMessage, tKey } from '@/components/messages'
import { Button, Notice, Panel, inputClass, labelClass } from '@/components/ui/controls'

const BANKS = Object.keys(PATCH_BANK_LABEL_KEYS) as PatchBank[]

/** A patch note, saved when the field loses focus. */
function NoteField({
  index,
  name,
  note,
  onSave,
  onDone,
}: {
  index: number
  name: string
  note: string
  onSave: (index: number, note: string) => Promise<boolean>
  onDone: () => void
}) {
  const { t } = useTranslation()
  const [draft, setDraft] = useState<string | null>(null)
  return (
    <input
      type="text"
      // Opened by its own button, so it takes focus at once.
      // oxlint-disable-next-line jsx-a11y/no-autofocus
      autoFocus
      aria-label={t('patches.noteFor', { name })}
      placeholder={t('patches.notePlaceholder')}
      className={cn(inputClass, 'w-full')}
      value={draft ?? note}
      onChange={(event) => setDraft(event.target.value)}
      onBlur={() => {
        if (draft === null || draft === note) return onDone()
        void onSave(index, draft).then((saved) => saved && onDone())
      }}
      onKeyDown={(event) => {
        // Enter and Escape confirm or cancel an IME conversion, not the note. Safari reports
        // isComposing too late, so keyCode 229 catches its confirming keystroke.
        if (event.nativeEvent.isComposing || event.keyCode === 229) return
        if (event.key === 'Enter') event.currentTarget.blur()
        if (event.key === 'Escape') {
          setDraft(null)
          onDone()
        }
      }}
    />
  )
}

/** One patch: number, name, disc position, a note shown as text, and its actions. */
function PatchRow({
  index,
  name,
  favourite,
  note,
  discClicks,
  sendNoteId,
  onFavourite,
  onSaveNote,
}: {
  index: number
  name: string
  favourite: boolean
  note: string
  discClicks: number
  sendNoteId: string
  onFavourite: () => void
  onSaveNote: (index: number, note: string) => Promise<boolean>
}) {
  const { t } = useTranslation()
  const [editing, setEditing] = useState(false)
  return (
    <li className="grid grid-cols-[3rem_minmax(0,1fr)_7.5rem] items-center gap-x-3 px-3 py-1.5 text-sm">
      <span
        className="font-mono text-muted-foreground"
        aria-label={t('patches.discPosition', { count: discClicks })}
      >
        {index}
      </span>
      <span className="min-w-0">
        <span className="block truncate text-heading">{name}</span>
        {editing ? (
          <NoteField
            index={index}
            name={name}
            note={note}
            onSave={onSaveNote}
            onDone={() => setEditing(false)}
          />
        ) : (
          note && <span className="block truncate text-xs text-muted-foreground">{note}</span>
        )}
      </span>
      <span className="flex justify-end gap-1">
        <Button
          variant="quiet"
          aria-label={note ? t('patches.editNote', { name }) : t('patches.addNote', { name })}
          aria-expanded={editing}
          icon={<NotebookPen size={16} aria-hidden />}
          onClick={() => setEditing(true)}
        />
        <Button
          variant="quiet"
          aria-pressed={favourite}
          aria-label={t('patches.favourite', { name })}
          icon={
            <Star size={16} aria-hidden className={favourite ? 'fill-glow text-glow' : undefined} />
          }
          onClick={onFavourite}
        />
        <Button
          variant="quiet"
          disabled
          aria-label={t('patches.send', { name })}
          aria-describedby={sendNoteId}
          icon={<Send size={16} aria-hidden />}
        />
      </span>
    </li>
  )
}

export function PatchesScreen() {
  const { t } = useTranslation()
  const { state, actions } = usePatches()
  const noteId = useId()
  const searchId = useId()

  return (
    <div className="flex flex-col gap-4">
      <h2 className="text-xl">{t('patches.title')}</h2>
      <FirmwareNote id={noteId}>{t('patches.sendNote')}</FirmwareNote>
      <Panel>
        <div className="flex flex-wrap items-end gap-3">
          <label className={labelClass} htmlFor={searchId}>
            {t('patches.search')}
            <input
              id={searchId}
              type="search"
              className={inputClass}
              value={state.query}
              onChange={(event) => actions.setQuery(event.target.value)}
            />
          </label>
          <label className={labelClass}>
            {t('patches.bankLabel')}
            <select
              className={inputClass}
              value={state.bank ?? ''}
              onChange={(event) =>
                actions.setBank((event.target.value || null) as PatchBank | null)
              }
            >
              <option value="">{t('patches.allBanks')}</option>
              {BANKS.map((bank) => (
                <option key={bank} value={bank}>
                  {tKey(t, PATCH_BANK_LABEL_KEYS[bank])}
                </option>
              ))}
            </select>
          </label>
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              className="accent-accent"
              checked={state.favouritesOnly}
              onChange={(event) => actions.setFavouritesOnly(event.target.checked)}
            />
            {t('patches.favouritesOnly')}
          </label>
        </div>
        <p role="status" className="mt-3 text-sm text-muted-foreground">
          {t('patches.count', { count: state.results.length })}
        </p>
        {state.error && (
          <Notice tone="error" role="alert" className="mt-2">
            {errorMessage(t, state.error)}
          </Notice>
        )}
      </Panel>
      <ul aria-label={t('patches.list')} className="flex flex-col gap-4">
        {BANKS.map((bank) => {
          const rows = state.results.filter(({ patch }) => patch.bank === bank)
          if (rows.length === 0) return null
          return (
            <li key={bank} className="overflow-clip rounded-sm border border-border bg-surface">
              <h3 className="sticky top-0 z-10 flex items-baseline gap-2 border-b border-border chrome px-3 py-1.5 text-base text-chrome-ink">
                {tKey(t, PATCH_BANK_LABEL_KEYS[bank])}
                <span className="font-mono text-xs font-medium text-chrome-ink-muted">
                  {rows.length}
                </span>
              </h3>
              <div
                aria-hidden
                className="grid grid-cols-[3rem_minmax(0,1fr)_7.5rem] gap-x-3 border-b border-border px-3 py-1 text-xs text-muted-foreground"
              >
                <span>{t('patches.col.number')}</span>
                <span>{t('patches.col.name')}</span>
                <span />
              </div>
              <ul className="divide-y divide-border">
                {rows.map(({ patch, favourite, note, discClicks }) => (
                  <PatchRow
                    key={patch.index}
                    index={patch.index}
                    name={patch.name}
                    favourite={favourite}
                    note={note}
                    discClicks={discClicks}
                    sendNoteId={noteId}
                    onFavourite={() => void actions.toggleFavourite(patch.index)}
                    onSaveNote={actions.setNote}
                  />
                ))}
              </ul>
            </li>
          )
        })}
      </ul>
    </div>
  )
}
