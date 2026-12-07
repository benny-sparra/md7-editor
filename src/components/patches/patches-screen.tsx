/**
 * F4: the 258 factory patches in bank tabs, with search, favourites and tags (§7), followed by
 * the user patches 258–359 from the active Set, which open the sample editor.
 */
import { ExternalLink, Star, X } from 'lucide-react'
import { Fragment, useId, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { useAudition } from '@/hooks/use-audition'
import type { CardController } from '@/hooks/use-card'
import type { SetController } from '@/hooks/use-set'
import { usePatchPreview, type PatchPreview } from '@/hooks/use-patch-preview'
import { usePatches } from '@/hooks/use-patches'
import { useSlots } from '@/hooks/use-slots'
import type { SlotNumber } from '@/lib/card/types'
import { dx7FactoryVoice } from '@/lib/patches/dx7'
import type { PatchBank } from '@/lib/patches/factory'
import { PATCH_BANK_LABEL_KEYS, discClicksFromZero, patchMatcher } from '@/lib/patches/search'
import { cn } from '@/lib/utils'
import { removeTag } from '@/lib/workspace/tags'
import { CardError } from '@/components/card/card-gate'
import { NeedsSet } from '@/components/sets/needs-set'
import { FIRMWARE_ISSUE_URL } from '@/components/gated/firmware-note'
import { AuditionButton } from '@/components/samples/audition-button'
import { RemovableTags } from '@/components/samples/removable-tags'
import { TrimEditor } from '@/components/samples/trim-editor'
import { errorMessage, tKey } from '@/components/messages'
import { Button, inputClass } from '@/components/ui/controls'
import { IconButton } from '@/components/ui/icon-button'
import { InfoTip } from '@/components/ui/info-tip'
import { Rocker } from '@/components/ui/rocker'
import { RowMenu } from '@/components/ui/row-menu'
import { Switch } from '@/components/ui/switch'
import { Toast, useDismissable } from '@/components/ui/toast'
import { Dx7Panel } from './dx7-panel'
import { JunoPanel } from './juno-panel'
import { LibraryView } from './library-view'
import { UserPatchRow } from './user-patch-row'
import { ViewTabs } from '@/components/ui/view-tabs'

const BANKS = Object.keys(PATCH_BANK_LABEL_KEYS) as PatchBank[]
const TABS = ['all', ...BANKS, 'user'] as const
type Tab = (typeof TABS)[number]

const headClass = 'px-2 py-1.5'

/** The screen's two views: the MD-7's own patches, and the sound library. */
type View = 'factory' | 'library'

/** A patch's tags as comma-separated text, saved when the field loses focus. */
function TagsField({
  index,
  name,
  tags,
  hintId,
  onSave,
  onDone,
}: {
  index: number
  name: string
  tags: readonly string[]
  /** The shared "separate with commas" hint. */
  hintId: string
  onSave: (index: number, tags: readonly string[]) => Promise<boolean>
  onDone: () => void
}) {
  const { t } = useTranslation()
  const text = tags.join(', ')
  const [draft, setDraft] = useState<string | null>(null)
  return (
    <input
      type="text"
      // Opened from the row's menu, so it takes focus at once.
      // oxlint-disable-next-line jsx-a11y/no-autofocus
      autoFocus
      aria-label={t('patches.tagsFor', { name })}
      aria-describedby={hintId}
      placeholder={t('patches.tagsPlaceholder')}
      className={cn(inputClass, 'mt-1 w-full')}
      value={draft ?? text}
      onChange={(event) => setDraft(event.target.value)}
      onBlur={() => {
        if (draft === null || draft === text) return onDone()
        void onSave(index, draft.split(',')).then((saved) => saved && onDone())
      }}
      onKeyDown={(event) => {
        // Enter and Escape confirm or cancel an IME conversion, not the tags. Safari reports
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

/**
 * One patch: favourite star, number, name with its tags, bank (on the All tab) and its menu. A
 * Juno-106 or DX7 patch's name opens its settings, folded out beneath the row.
 */
function PatchRow({
  index,
  name,
  bank,
  showBank,
  favourite,
  tags,
  discClicks,
  preview,
  previewWhyId,
  tagsHintId,
  columns,
  foldId,
  settingsOpen,
  onToggleSettings,
  onFavourite,
  onSaveTags,
}: {
  index: number
  name: string
  bank: PatchBank
  showBank: boolean
  favourite: boolean
  tags: readonly string[]
  discClicks: number
  preview: PatchPreview
  previewWhyId: string
  tagsHintId: string
  /** Columns in the table, so the settings can span them all. */
  columns: number
  foldId: string
  settingsOpen: boolean
  /** Shows or hides the settings; absent for patches without a settings view. */
  onToggleSettings?: () => void
  onFavourite: () => void
  onSaveTags: (index: number, tags: readonly string[]) => Promise<boolean>
}) {
  const { t } = useTranslation()
  const [editing, setEditing] = useState(false)
  const nameButton = useRef<HTMLButtonElement>(null)
  const playing = preview.playing === index
  const settingsId = `${foldId}-${index}`
  return (
    <Fragment>
      <tr
        className={cn(
          'transition-colors',
          playing ? 'bg-accent/10' : settingsOpen ? 'bg-tone-patches-wash' : 'hover:bg-surface',
        )}
      >
        <td className="px-2 py-1">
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
        </td>
        <td className="px-2 py-1">
          <AuditionButton
            playing={playing}
            label={t('patches.preview', { name })}
            disabled={!preview.supported}
            describedBy={preview.supported ? undefined : previewWhyId}
            onPlay={() => void preview.play(index)}
            onStop={preview.stop}
          />
        </td>
        <th scope="row" className="px-2 py-1.5 font-mono text-base font-normal text-glow">
          <span title={t('patches.discPosition', { count: discClicks })}>{index}</span>
          <span className="sr-only">{t('patches.discPosition', { count: discClicks })}</span>
        </th>
        <td className="max-w-0 px-2 py-1.5">
          {onToggleSettings ? (
            <button
              ref={nameButton}
              type="button"
              aria-label={t('patches.showSettings', { name })}
              aria-expanded={settingsOpen}
              aria-controls={settingsOpen ? settingsId : undefined}
              onClick={onToggleSettings}
              className="block max-w-full cursor-pointer truncate rounded-xs text-left text-heading underline-offset-2 hover:underline"
            >
              {name}
            </button>
          ) : (
            <span className="block truncate text-heading">{name}</span>
          )}
          {editing ? (
            <TagsField
              index={index}
              name={name}
              tags={tags}
              hintId={tagsHintId}
              onSave={onSaveTags}
              onDone={() => setEditing(false)}
            />
          ) : (
            <RemovableTags
              tags={tags}
              label={t('patches.tagsFor', { name })}
              removeLabel={(tag) => t('patches.untagOne', { tag, name })}
              onRemove={(tag) => void onSaveTags(index, removeTag(tags, tag))}
              className="mt-1"
            />
          )}
        </td>
        {showBank && (
          <td className="px-2 py-1.5 text-xs whitespace-nowrap text-muted-foreground">
            {tKey(t, PATCH_BANK_LABEL_KEYS[bank])}
          </td>
        )}
        <td className="px-2 py-1 text-right">
          <RowMenu
            label={t('patches.menu', { name })}
            items={[
              ...(onToggleSettings
                ? [
                    {
                      label: settingsOpen
                        ? t('patches.action.hideSettings')
                        : t('patches.action.showSettings'),
                      onSelect: onToggleSettings,
                    },
                  ]
                : []),
              {
                label: tags.length > 0 ? t('patches.action.editTags') : t('patches.action.addTags'),
                onSelect: () => setEditing(true),
              },
              ...(tags.length > 0
                ? [
                    {
                      label: t('patches.action.clearTags'),
                      onSelect: () => void onSaveTags(index, []),
                    },
                  ]
                : []),
              {
                label: favourite ? t('patches.action.unfavourite') : t('patches.action.favourite'),
                onSelect: onFavourite,
              },
            ]}
          />
        </td>
      </tr>
      {settingsOpen && onToggleSettings && (
        <tr id={settingsId} className="bg-tone-patches-wash">
          <td colSpan={columns} className="px-2 pt-1 pb-3">
            {/* Framed like a slot's edit area, with its close button at the top right. */}
            <header className="mb-1 flex justify-end">
              <IconButton
                variant="quiet"
                size="icon"
                label={t('patches.hideSettingsOf', { name })}
                icon={<X size={16} aria-hidden />}
                onClick={() => {
                  onToggleSettings()
                  nameButton.current?.focus()
                }}
              />
            </header>
            {bank === 'dx7' ? (
              <Dx7Panel voice={dx7FactoryVoice(index)} name={name} />
            ) : (
              <JunoPanel index={index} name={name} />
            )}
          </td>
        </tr>
      )}
    </Fragment>
  )
}

/** Why patches can't be sent yet, and how to reach one on the MD-7 meanwhile. */
function SendTip() {
  const { t } = useTranslation()
  return (
    <InfoTip label={t('firmware.needed')} className="-my-1 shrink-0">
      <p className="font-medium text-heading">{t('firmware.needed')}</p>
      <p className="mt-1">{t('patches.sendNote')}</p>
      <a
        href={FIRMWARE_ISSUE_URL}
        target="_blank"
        rel="noreferrer"
        className="mt-1 inline-flex items-center gap-1 text-surface-foreground underline"
      >
        {t('firmware.link')}
        <ExternalLink size={12} aria-hidden />
        <span className="sr-only">{t('common.newTab')}</span>
      </a>
    </InfoTip>
  )
}

export function PatchesScreen({ card, set }: { card: CardController; set: SetController }) {
  const { t } = useTranslation()
  const { state, actions } = usePatches()
  const preview = usePatchPreview()
  const slots = useSlots(set)
  const audition = useAudition()
  const [view, setView] = useState<View>('factory')
  // The Library mounts when first shown, then stays, so its search and open voice survive a switch.
  const [libraryShown, setLibraryShown] = useState(false)
  const viewsId = useId()
  const [userTab, setUserTab] = useState(false)
  const [editing, setEditing] = useState<SlotNumber | null>(null)
  // The open sample editor's close, which asks first about an unsaved edit.
  const closeEditor = useRef<() => void>(null)
  // The factory patch whose settings are folded out.
  const [inspecting, setInspecting] = useState<number | null>(null)
  const tabsId = useId()
  const previewWhyId = useId()
  const tagsHintId = useId()
  const foldId = useId()
  const [error, dismissError] = useDismissable(state.error ?? preview.error)
  const [slotError, dismissSlotError] = useDismissable(slots.state.error)
  const tab: Tab = userTab ? 'user' : (state.bank ?? 'all')
  const showBank = tab === 'all'
  const columns = showBank ? 6 : 5
  // The user patches are the active Set's slots; the card only matters when it's applied.
  const ready = set.state.status === 'ready'

  // Filled slots only: an empty one is "- reserved -" on the MD-7 and plays nothing.
  const filled = useMemo(
    () =>
      ready
        ? slots.state.rows.flatMap((row) => (row.record ? [{ ...row, record: row.record }] : []))
        : [],
    [ready, slots.state.rows],
  )
  const userMatches = useMemo(() => {
    const matches = patchMatcher(state.query)
    return filled.filter(
      (row) =>
        (!state.favouritesOnly || row.favourite) &&
        matches(row.slot, row.displayName, row.record.file),
    )
  }, [filled, state.query, state.favouritesOnly])
  const userRows = tab === 'all' || tab === 'user' ? userMatches : []
  const factoryRows = tab === 'user' ? [] : state.results
  const editRow = filled.find((row) => row.slot === editing)
  // What choosing each tab would show, so while searching the counts say where the matches are.
  const sizes: Record<Tab, number | null> = {
    ...state.counts,
    all: BANKS.reduce((sum, bank) => sum + state.counts[bank], 0) + userMatches.length,
    user: ready ? userMatches.length : null,
  }

  return (
    <div className="flex flex-1 flex-col gap-4">
      <h2 className="sr-only">{t('patches.title')}</h2>
      <ViewTabs
        label={t('patches.views')}
        idBase={viewsId}
        value={view}
        onChange={(next) => {
          setView(next)
          if (next === 'library') setLibraryShown(true)
        }}
        items={(['factory', 'library'] as const).map((id) => ({
          id,
          label: t(`patches.view.${id}`),
        }))}
      />
      <div
        role="tabpanel"
        id={`${viewsId}-factory-panel`}
        aria-labelledby={`${viewsId}-factory`}
        hidden={view !== 'factory'}
        className="grid gap-4 md:-mb-4 md:flex-1 md:grid-cols-[15rem_minmax(0,1fr)] md:gap-6"
      >
        {/* Search sits over the banks, as it covers them all; the counts show where it matched. */}
        <div className="flex flex-col gap-3">
          <input
            type="search"
            aria-label={t('patches.search')}
            placeholder={t('patches.search')}
            className={cn(inputClass, 'w-full')}
            value={state.query}
            onChange={(event) => {
              const next = event.target.value
              // A new search looks in every bank, the user patches included.
              if (state.query.trim() === '' && next.trim() !== '') setUserTab(false)
              actions.setQuery(next)
            }}
          />
          <div className="min-h-0 md:flex-1">
            <Rocker
              vertical
              label={t('patches.tabs')}
              idBase={tabsId}
              value={tab}
              onChange={(next) => {
                setUserTab(next === 'user')
                actions.setBank(next === 'all' || next === 'user' ? null : next)
              }}
              items={TABS.map((name) => ({
                id: name,
                // The counts stand in a column at the right, as in DX7 libraries.
                label: (
                  <span className="flex items-baseline justify-between">
                    <span>
                      {name === 'all'
                        ? t('patches.allBanks')
                        : name === 'user'
                          ? t('patches.bank.user')
                          : tKey(t, PATCH_BANK_LABEL_KEYS[name])}
                    </span>
                    {sizes[name] !== null && (
                      <span className="ml-1.5 font-mono font-normal tracking-normal opacity-70">
                        {sizes[name]}
                      </span>
                    )}
                  </span>
                ),
              }))}
            />
          </div>
        </div>
        <div
          role="tabpanel"
          id={`${tabsId}-${tab}-panel`}
          aria-labelledby={`${tabsId}-${tab}`}
          className="flex min-w-0 flex-col gap-2"
        >
          <div className="flex flex-wrap items-center justify-end gap-4">
            <p role="status" className="mr-auto text-sm text-muted-foreground">
              {t('patches.count', { count: factoryRows.length + userRows.length })}
            </p>
            <SendTip />
            <Switch
              label={t('patches.favouritesOnly')}
              checked={state.favouritesOnly}
              onChange={actions.setFavouritesOnly}
            />
          </div>
          {!preview.supported && (
            <p id={previewWhyId} hidden>
              {t('patches.previewNote')}
            </p>
          )}
          <p id={tagsHintId} hidden>
            {t('patches.tagsHint')}
          </p>
          {error && (
            <Toast tone="error" onDismiss={dismissError}>
              {errorMessage(t, error)}
            </Toast>
          )}
          {slotError && (
            <Toast tone="error" onDismiss={dismissSlotError}>
              {slotError.slot !== null && `${t('slots.errorFor', { slot: slotError.slot })} `}
              {errorMessage(t, slotError.code)}
            </Toast>
          )}
          {ready && <CardError card={card} />}
          {tab === 'user' && !ready ? (
            <NeedsSet />
          ) : (
            <div key={tab} className="relative overflow-x-auto motion-safe:animate-enter">
              <table className="w-full min-w-[30rem] table-fixed text-left text-sm">
                <caption className="sr-only">{t('patches.list')}</caption>
                <colgroup>
                  <col className="w-12" />
                  <col className="w-12" />
                  <col className="w-16" />
                  <col />
                  {showBank && <col className="w-28" />}
                  <col className="w-12" />
                </colgroup>
                <thead className="border-b border-border-strong font-display text-[10px] tracking-[0.14em] text-muted-foreground uppercase">
                  <tr>
                    <th scope="col" className={headClass}>
                      <span className="sr-only">{t('patches.col.favourite')}</span>
                    </th>
                    <th scope="col" className={headClass}>
                      <span className="sr-only">{t('patches.col.play')}</span>
                    </th>
                    <th scope="col" className={headClass}>
                      {t('patches.col.number')}
                    </th>
                    <th scope="col" className={headClass}>
                      {t('patches.col.name')}
                    </th>
                    {showBank && (
                      <th scope="col" className={headClass}>
                        {t('patches.col.bank')}
                      </th>
                    )}
                    <th scope="col" className={headClass}>
                      <span className="sr-only">{t('patches.col.actions')}</span>
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {factoryRows.map(({ patch, favourite, tags, discClicks }) => (
                    <PatchRow
                      key={patch.index}
                      index={patch.index}
                      name={patch.name}
                      bank={patch.bank}
                      showBank={showBank}
                      favourite={favourite}
                      tags={tags}
                      discClicks={discClicks}
                      preview={preview}
                      previewWhyId={previewWhyId}
                      tagsHintId={tagsHintId}
                      columns={columns}
                      foldId={foldId}
                      settingsOpen={inspecting === patch.index}
                      onToggleSettings={
                        patch.bank === 'juno106' || patch.bank === 'dx7'
                          ? () => setInspecting(inspecting === patch.index ? null : patch.index)
                          : undefined
                      }
                      onFavourite={() => void actions.toggleFavourite(patch.index)}
                      onSaveTags={actions.setTags}
                    />
                  ))}
                  {userRows.map((row) => (
                    <UserPatchRow
                      key={row.slot}
                      row={row}
                      showBank={showBank}
                      columns={columns}
                      discClicks={discClicksFromZero(row.slot)}
                      store={set.state.source}
                      audition={audition}
                      foldId={foldId}
                      editor={
                        editRow?.slot === row.slot ? (
                          <TrimEditor
                            key={editRow.slot}
                            set={set}
                            record={editRow.record}
                            wav={editRow.wav}
                            rows={slots.state.rows}
                            actions={slots.actions}
                            audition={audition}
                            onClose={() => setEditing(null)}
                            closeRef={closeEditor}
                          />
                        ) : null
                      }
                      // Closing goes through the editor, which asks first about an unsaved edit.
                      onEdit={() =>
                        editing === row.slot ? closeEditor.current?.() : setEditing(row.slot)
                      }
                      onFavourite={() => void slots.actions.toggleFavourite(row.slot)}
                    />
                  ))}
                  {tab === 'user' && userRows.length === 0 && (
                    <tr>
                      <td colSpan={columns} className="px-2 py-3 text-muted-foreground">
                        {t(filled.length === 0 ? 'patches.noUserPatches' : 'patches.noMatch')}
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          )}
          {tab === 'all' && !ready && (
            <p className="text-sm text-muted-foreground">{t('patches.userNeedsCard')}</p>
          )}
        </div>
      </div>
      {libraryShown && (
        <div
          role="tabpanel"
          id={`${viewsId}-library-panel`}
          aria-labelledby={`${viewsId}-library`}
          hidden={view !== 'library'}
        >
          <LibraryView />
        </div>
      )}
    </div>
  )
}
