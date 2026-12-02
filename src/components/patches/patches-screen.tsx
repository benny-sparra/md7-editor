/** F4: the 258 factory patches with search, bank filter, favourites and notes (§7). */
import { Send, Star } from 'lucide-react'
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
}: {
  index: number
  name: string
  note: string
  onSave: (index: number, note: string) => Promise<boolean>
}) {
  const { t } = useTranslation()
  const [draft, setDraft] = useState<string | null>(null)
  return (
    <input
      type="text"
      aria-label={t('patches.noteFor', { name })}
      placeholder={t('patches.notePlaceholder')}
      className={cn(inputClass, 'w-full')}
      value={draft ?? note}
      onChange={(event) => setDraft(event.target.value)}
      onBlur={() => {
        if (draft === null || draft === note) return setDraft(null)
        void onSave(index, draft).then((saved) => saved && setDraft(null))
      }}
      onKeyDown={(event) => {
        if (event.key === 'Enter') event.currentTarget.blur()
        if (event.key === 'Escape') setDraft(null)
      }}
    />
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
      <ul
        aria-label={t('patches.list')}
        className="flex flex-col divide-y divide-border border border-border"
      >
        {state.results.map(({ patch, favourite, note, discClicks }) => (
          <li
            key={patch.index}
            className="grid grid-cols-[3rem_minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1 bg-surface px-3 py-2 text-sm md:grid-cols-[3rem_minmax(0,16rem)_minmax(0,1fr)_auto]"
          >
            <span className="font-mono text-muted-foreground">{patch.index}</span>
            <span className="min-w-0">
              <span className="block truncate text-heading">{patch.name}</span>
              <span className="block text-xs text-muted-foreground">
                {tKey(t, PATCH_BANK_LABEL_KEYS[patch.bank])} ·{' '}
                {t('patches.discPosition', { count: discClicks })}
              </span>
            </span>
            <span className="col-span-3 md:col-span-1">
              <NoteField
                index={patch.index}
                name={patch.name}
                note={note}
                onSave={actions.setNote}
              />
            </span>
            <span className="col-start-3 row-start-1 flex gap-1 md:col-start-4">
              <Button
                variant="quiet"
                aria-pressed={favourite}
                aria-label={t('patches.favourite', { name: patch.name })}
                icon={
                  <Star
                    size={16}
                    aria-hidden
                    className={favourite ? 'fill-accent text-accent' : undefined}
                  />
                }
                onClick={() => void actions.toggleFavourite(patch.index)}
              />
              <Button
                variant="quiet"
                disabled
                aria-label={t('patches.send', { name: patch.name })}
                aria-describedby={noteId}
                icon={<Send size={16} aria-hidden />}
              />
            </span>
          </li>
        ))}
      </ul>
    </div>
  )
}
