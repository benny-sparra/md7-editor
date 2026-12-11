/**
 * F4: the 258 factory patches in bank tabs, with search, favourites and tags (§7), followed by
 * the user patches 258–359 from the active Set, which open the sample editor, and My patches, the
 * voices the user has copied from the DX7 libraries.
 */
import { Star, X } from 'lucide-react'
import { Fragment, memo, useCallback, useEffect, useId, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { useAudition } from '@/hooks/use-audition'
import type { MonitorActions, MonitorState } from '@/hooks/use-monitor'
import { useMyPatches } from '@/hooks/use-my-patches'
import type { CardController } from '@/hooks/use-card'
import type { SetController } from '@/hooks/use-set'
import { usePatchPreview } from '@/hooks/use-patch-preview'
import { usePatches } from '@/hooks/use-patches'
import { useSlots } from '@/hooks/use-slots'
import type { SlotNumber } from '@/lib/card/types'
import { dx7FactoryVoice, type Dx7Voice } from '@/lib/patches/dx7'
import { FACTORY_PATCHES, type PatchBank } from '@/lib/patches/factory'
import type { JunoPatch } from '@/lib/patches/juno'
import { PATCH_BANK_LABEL_KEYS, discClicksFromZero, patchMatcher } from '@/lib/patches/search'
import { factoryPatchWire, silentPatch } from '@/lib/patches/wire'
import { matchesEveryWord, searchWords } from '@/lib/text-search'
import { cn } from '@/lib/utils'
import type { TagCount } from '@/lib/workspace/tags'
import { CardError } from '@/components/card/card-gate'
import { NeedsSet } from '@/components/sets/needs-set'
import { AuditionButton } from '@/components/samples/audition-button'
import { RemovableTags } from '@/components/samples/removable-tags'
import { TrimEditor } from '@/components/samples/trim-editor'
import { errorMessage, tKey } from '@/components/messages'
import { ModeSignpost } from '@/components/ui/mode-signpost'
import { Button, inputClass } from '@/components/ui/controls'
import { IconButton } from '@/components/ui/icon-button'
import { InfoTip } from '@/components/ui/info-tip'
import { Rocker } from '@/components/ui/rocker'
import { RowMenu } from '@/components/ui/row-menu'
import { Switch } from '@/components/ui/switch'
import { Toast, useDismissable } from '@/components/ui/toast'
import { Dx7Editor } from './dx7-editor'
import { JunoPanel } from './juno-panel'
import { LibraryView } from './library-view'
import { Md7Panel } from './md7-panel'
import { MyPatchRow, myPatchWire } from './my-patch-row'
import type { KeyboardPatch } from './patch-keyboard'
import { PatchTags, PatchTagsDialog } from './patch-tags'
import { UserPatchRow } from './user-patch-row'
import { ViewTabs } from '@/components/ui/view-tabs'

const BANKS = Object.keys(PATCH_BANK_LABEL_KEYS) as PatchBank[]
const TABS = ['all', ...BANKS, 'user', 'mine'] as const
type Tab = (typeof TABS)[number]

const headClass = 'px-2 py-1.5'

/** The screen's two views: the MD-7's own patches, and the sound library. */
type View = 'factory' | 'library'

/** The views of a patch's details: its settings (Juno-106 and DX7 only) and its tags. */
type DetailsTab = 'settings' | 'tags'

/** Mounted once and left alone while the factory list changes beside it. */
const Library = memo(LibraryView)

/**
 * One patch: favourite star, Play, number, name with its tags, bank (on the All tab) and its menu.
 * The name folds out the patch's details beneath the row, framed like a slot's edit area: tabs for
 * its settings (Juno-106 and DX7, which can be changed) and its tags, and a close button.
 *
 * Memoised: every step of a settings knob changes the patch metadata, and only the row being
 * edited may render for it. So its props are plain values and functions that keep their identity.
 */
const PatchRow = memo(function PatchRow({
  index,
  name,
  bank,
  showBank,
  favourite,
  tags,
  discClicks,
  junoEdit,
  dx7Edit,
  playing,
  onPlay,
  onStop,
  previewNoteId,
  knownTags,
  columns,
  foldId,
  open,
  onToggle,
  onFavourite,
  onSaveTags,
  onTag,
  onEditJuno,
  onEditDx7,
}: {
  index: number
  name: string
  bank: PatchBank
  showBank: boolean
  favourite: boolean
  tags: readonly string[]
  discClicks: number
  /** The user's version of a Juno-106 patch, which is what Play plays and the settings show. */
  junoEdit: JunoPatch | null
  /** The same for a DX7 patch. */
  dx7Edit: Dx7Voice | null
  /** Its preview is loading or playing. */
  playing: boolean
  onPlay: (index: number, wire: string) => void
  onStop: () => void
  /** The text saying what Play in the browser is. */
  previewNoteId: string
  /** Every tag on a factory patch, for the tag picker to suggest. */
  knownTags: readonly TagCount[]
  /** Columns in the table, so the details can span them all. */
  columns: number
  foldId: string
  /** Whether the details are folded out. */
  open: boolean
  onToggle: (index: number) => void
  onFavourite: (index: number) => Promise<boolean>
  onSaveTags: (index: number, tags: readonly string[]) => Promise<boolean>
  onTag: (index: number, given: string, on: boolean) => Promise<number>
  onEditJuno: (index: number, patch: JunoPatch | null) => Promise<boolean>
  onEditDx7: (index: number, voice: Dx7Voice | null) => Promise<boolean>
}) {
  const { t } = useTranslation()
  const [tagging, setTagging] = useState(false)
  const factoryVoice = useMemo(
    () => (bank === 'dx7' ? dx7FactoryVoice(index) : null),
    [bank, index],
  )
  const tagThis = (given: string, on: boolean) => onTag(index, given, on)
  const hasSettings = bank === 'juno106' || bank === 'dx7'
  const [tab, setTab] = useState<DetailsTab>(hasSettings ? 'settings' : 'tags')
  // The Tags tab is short; it keeps the height of the settings it was opened from.
  const [tagsFloor, setTagsFloor] = useState<number>()
  const settingsPanel = useRef<HTMLDivElement>(null)
  const nameButton = useRef<HTMLButtonElement>(null)
  const tabsId = useId()
  const headingId = useId()
  const play = () =>
    onPlay(index, factoryPatchWire({ index, bank }, { juno: junoEdit, dx7: dx7Edit }))
  const toggle = () => onToggle(index)
  const star = () => void onFavourite(index)
  const detailsId = `${foldId}-${index}`
  const silent = silentPatch({ index, bank }, { juno: junoEdit })
  const silentId = `${detailsId}-silent`
  const tabs: DetailsTab[] = hasSettings ? ['settings', 'tags'] : ['tags']
  const showing = hasSettings ? tab : 'tags'
  const choose = (next: DetailsTab) => {
    if (next === 'tags' && showing !== 'tags') {
      setTagsFloor(settingsPanel.current?.offsetHeight || undefined)
    }
    setTab(next)
  }
  return (
    <Fragment>
      <tr
        className={cn(
          'transition-colors',
          playing ? 'bg-accent/10' : open ? 'bg-tone-patches-wash' : 'hover:bg-surface',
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
            onClick={star}
          />
        </td>
        <td className="px-2 py-1">
          <AuditionButton
            playing={playing}
            label={t('patches.preview', { name })}
            // Still a Stop if an edit silences a patch that's playing.
            disabled={silent !== null && !playing}
            describedBy={silent ? silentId : previewNoteId}
            onPlay={play}
            onStop={onStop}
          />
          {silent && (
            <span id={silentId} hidden>
              {t(`patches.silent.${silent}`, { name })}
            </span>
          )}
        </td>
        <th scope="row" className="px-2 py-1.5 font-mono text-base font-normal text-glow">
          <span title={t('patches.discPosition', { count: discClicks })}>{index}</span>
          <span className="sr-only">{t('patches.discPosition', { count: discClicks })}</span>
        </th>
        <td className="max-w-0 px-2 py-1.5">
          <span className="flex items-center gap-2">
            <button
              ref={nameButton}
              type="button"
              aria-label={t(hasSettings ? 'patches.open' : 'patches.openTags', { name })}
              aria-expanded={open}
              aria-controls={open ? detailsId : undefined}
              onClick={toggle}
              className="block max-w-full cursor-pointer truncate rounded-xs text-left text-heading underline-offset-2 hover:underline"
            >
              {name}
            </button>
            {(junoEdit || dx7Edit) && (
              <span className="shrink-0 rounded-xs border border-border-strong px-1 font-display text-[10px] tracking-[0.14em] text-muted-foreground uppercase">
                {t('patches.edited')}
              </span>
            )}
            {silent && (
              <span className="shrink-0 rounded-xs border border-border-strong px-1 font-display text-[10px] tracking-[0.14em] text-muted-foreground uppercase">
                {t('patches.silent.marker')}
              </span>
            )}
          </span>
          {/* The open Tags tab shows the chips instead, so there's one button per tag. */}
          {!(open && showing === 'tags') && (
            <RemovableTags
              tags={tags}
              label={t('patches.tagsFor', { name })}
              removeLabel={(tag) => t('patches.untagOne', { tag, name })}
              onRemove={(tag) => void onTag(index, tag, false)}
              className="mt-1"
            />
          )}
          {tagging && (
            <PatchTagsDialog
              name={name}
              tags={tags}
              known={knownTags}
              onTag={tagThis}
              onClose={() => setTagging(false)}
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
              ...(hasSettings
                ? [
                    open && showing === 'settings'
                      ? { label: t('patches.action.hideSettings'), onSelect: toggle }
                      : {
                          label: t('patches.action.showSettings'),
                          onSelect: () => {
                            choose('settings')
                            if (!open) toggle()
                          },
                        },
                  ]
                : []),
              { label: t('tagPicker.button'), onSelect: () => setTagging(true) },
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
                onSelect: star,
              },
            ]}
          />
        </td>
      </tr>
      {open && (
        <tr id={detailsId} className="bg-tone-patches-wash">
          <td colSpan={columns} className="px-2 pt-1 pb-3">
            <section aria-labelledby={headingId} className="flex flex-col">
              {/* Framed like a slot's edit area: its views as tabs, its close button at the right. */}
              <header className="mb-3 flex items-center gap-4">
                <h3 id={headingId} className="sr-only">
                  {t('patches.detailsOf', { name })}
                </h3>
                <ViewTabs
                  label={t('patches.detailsTabs')}
                  idBase={tabsId}
                  value={showing}
                  onChange={choose}
                  items={tabs.map((id) => ({ id, label: t(`patches.tab.${id}`) }))}
                />
                <IconButton
                  variant="quiet"
                  size="icon"
                  className="ml-auto"
                  label={t('patches.closeDetailsOf', { name })}
                  icon={<X size={16} aria-hidden />}
                  onClick={() => {
                    toggle()
                    nameButton.current?.focus()
                  }}
                />
              </header>
              {showing === 'settings' && (
                <div
                  ref={settingsPanel}
                  role="tabpanel"
                  id={`${tabsId}-settings-panel`}
                  aria-labelledby={`${tabsId}-settings`}
                >
                  {factoryVoice ? (
                    <Dx7Editor
                      original={factoryVoice}
                      name={name}
                      edit={dx7Edit}
                      onChange={(voice) => void onEditDx7(index, voice)}
                    />
                  ) : (
                    <JunoPanel
                      index={index}
                      name={name}
                      edit={junoEdit}
                      onChange={(patch) => void onEditJuno(index, patch)}
                    />
                  )}
                </div>
              )}
              {showing === 'tags' && (
                <div
                  role="tabpanel"
                  id={`${tabsId}-tags-panel`}
                  aria-labelledby={`${tabsId}-tags`}
                  className="flex flex-col"
                  style={tagsFloor ? { minHeight: tagsFloor } : undefined}
                >
                  <PatchTags name={name} tags={tags} known={knownTags} onTag={tagThis} />
                </div>
              )}
            </section>
          </td>
        </tr>
      )}
    </Fragment>
  )
})

export function PatchesScreen({
  card,
  set,
  monitor,
  subscribeMidi,
  onKeyboardPatch,
}: {
  card: CardController
  set: SetController
  monitor: MonitorState
  subscribeMidi: MonitorActions['subscribe']
  /** Tells the floating keyboard what to play. */
  onKeyboardPatch: (patch: KeyboardPatch | null) => void
}) {
  const { t } = useTranslation()
  const { state, actions } = usePatches()
  const preview = usePatchPreview()
  const slots = useSlots(set)
  const audition = useAudition()
  const [view, setView] = useState<View>('factory')
  // The Library mounts when first shown, then stays, so its search and open voice survive a switch.
  const [libraryShown, setLibraryShown] = useState(false)
  const viewsId = useId()
  // The user patches and My patches tabs, which aren't factory banks.
  const [ownTab, setOwnTab] = useState<'user' | 'mine' | null>(null)
  const mine = useMyPatches()
  // The patch of the user's own whose details are folded out.
  const [inspectingMine, setInspectingMine] = useState<string | null>(null)
  const tabPanel = useRef<HTMLDivElement>(null)
  const [editing, setEditing] = useState<SlotNumber | null>(null)
  // The open sample editor's close, which asks first about an unsaved edit.
  const closeEditor = useRef<() => void>(null)
  // The factory patch whose details are folded out.
  const [inspecting, setInspecting] = useState<number | null>(null)
  // The patch the keyboard plays: the last one played, opened or changed. A factory patch's
  // number, or the id of one of the user's own.
  const [chosen, setChosen] = useState<number | string | null>(null)
  const chosenMine = mine.patches.find((patch) => patch.id === chosen)
  const chosenPatch = FACTORY_PATCHES.find((patch) => patch.index === chosen)
  const chosenSilent = chosenPatch
    ? silentPatch(chosenPatch, actions.edits(chosenPatch.index))
    : null
  const toggleDetails = useCallback((index: number) => {
    setChosen(index)
    setInspecting((current) => (current === index ? null : index))
  }, [])
  const { play } = preview
  const playPatch = useCallback(
    (index: number, wire: string) => {
      setChosen(index)
      void play(index, wire)
    },
    [play],
  )
  const { editJuno, editDx7 } = actions
  const changeJuno = useCallback(
    (index: number, patch: JunoPatch | null) => {
      setChosen(index)
      return editJuno(index, patch)
    },
    [editJuno],
  )
  const changeDx7 = useCallback(
    (index: number, voice: Dx7Voice | null) => {
      setChosen(index)
      return editDx7(index, voice)
    },
    [editDx7],
  )
  const playMine = useCallback(
    (id: string, wire: string) => {
      setChosen(id)
      void play(id, wire)
    },
    [play],
  )
  const toggleMine = useCallback((id: string) => {
    setChosen(id)
    setInspectingMine((current) => (current === id ? null : id))
  }, [])
  const { edit: editMine } = mine
  const changeMine = useCallback(
    (id: string, voice: Dx7Voice | null) => {
      setChosen(id)
      return editMine(id, voice)
    },
    [editMine],
  )
  const { remove: forgetMine } = mine
  const { stop } = preview
  const removeMine = useCallback(
    (id: string) => {
      stop()
      void forgetMine(id).then((removed) => {
        // After the dialog has closed and tried to hand focus back.
        if (removed) requestAnimationFrame(() => tabPanel.current?.focus())
      })
    },
    [forgetMine, stop],
  )
  const editSample = useCallback(
    // Closing goes through the editor, which asks first about an unsaved edit.
    (slot: SlotNumber, open: boolean) => (open ? closeEditor.current?.() : setEditing(slot)),
    [],
  )
  const silentNote =
    chosenPatch && chosenSilent
      ? t(`patches.silent.${chosenSilent}`, { name: chosenPatch.name })
      : null
  const { get: getMine } = mine
  const { edits } = actions
  useEffect(() => {
    // Nothing chosen on this visit: the keyboard keeps the patch from the last one.
    if (chosen === null) return
    onKeyboardPatch(
      chosenMine
        ? {
            name: chosenMine.name,
            md7: null,
            wire: () => myPatchWire(getMine(chosenMine.id) ?? chosenMine),
            silent: null,
            onPlay: stop,
          }
        : chosenPatch
          ? {
              name: chosenPatch.name,
              md7: chosenPatch.index,
              wire: () => factoryPatchWire(chosenPatch, edits(chosenPatch.index)),
              silent: silentNote,
              onPlay: stop,
            }
          : null,
    )
  }, [chosen, chosenMine, chosenPatch, silentNote, getMine, edits, stop, onKeyboardPatch])
  const tabsId = useId()
  const previewNoteId = useId()
  const foldId = useId()
  const [error, dismissError] = useDismissable(state.error ?? mine.error ?? preview.error)
  const [slotError, dismissSlotError] = useDismissable(slots.state.error)
  const tab: Tab = ownTab ?? state.bank ?? 'all'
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
  const myMatches = useMemo(() => {
    const words = searchWords(state.query)
    return mine.patches.filter(
      (patch) =>
        (!state.favouritesOnly || patch.favourite) &&
        matchesEveryWord(words, [patch.name, ...patch.tags]),
    )
  }, [mine.patches, state.query, state.favouritesOnly])
  const userRows = tab === 'all' || tab === 'user' ? userMatches : []
  const myRows = tab === 'all' || tab === 'mine' ? myMatches : []
  const factoryRows = ownTab ? [] : state.results
  const editRow = filled.find((row) => row.slot === editing)
  // What choosing each tab would show, so while searching the counts say where the matches are.
  const sizes: Record<Tab, number | null> = {
    ...state.counts,
    all:
      BANKS.reduce((sum, bank) => sum + state.counts[bank], 0) +
      userMatches.length +
      myMatches.length,
    user: ready ? userMatches.length : null,
    mine: myMatches.length,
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
        className="grid gap-4 md:flex-1 md:grid-cols-[15rem_minmax(0,1fr)] md:gap-6"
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
              // A new search looks in every bank, the user's patches included.
              if (state.query.trim() === '' && next.trim() !== '') setOwnTab(null)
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
                const own = next === 'user' || next === 'mine'
                setOwnTab(own ? next : null)
                actions.setBank(own || next === 'all' ? null : next)
              }}
              items={TABS.map((name) => ({
                id: name,
                // The counts stand in a column at the right, as in DX7 libraries.
                label: (
                  <span className="flex items-baseline justify-between">
                    <span>
                      {name === 'all'
                        ? t('patches.allBanks')
                        : name === 'user' || name === 'mine'
                          ? t(`patches.bank.${name}`)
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
        {/* The MD-7's panel, then the bank's patches. */}
        <div className="flex min-w-0 flex-col gap-2">
          <Md7Panel
            monitor={monitor}
            subscribe={subscribeMidi}
            patch={chosenPatch?.index ?? null}
            ownPatch={chosenMine?.name ?? null}
          />
          <div
            ref={tabPanel}
            // Focused after one of the user's patches is removed, as its row is gone.
            tabIndex={-1}
            role="tabpanel"
            id={`${tabsId}-${tab}-panel`}
            aria-labelledby={`${tabsId}-${tab}`}
            className="flex min-w-0 flex-col gap-2"
          >
            <div className="flex flex-wrap items-center justify-end gap-4">
              <div className="mr-auto flex items-center gap-1">
                <p role="status" className="text-sm text-muted-foreground">
                  {t('patches.count', {
                    count: factoryRows.length + userRows.length + myRows.length,
                  })}
                </p>
                {/* The User bank is the set's sample slots, which more modes use than the factory patches. */}
                {tab === 'user' ? (
                  <ModeSignpost data="slots" />
                ) : (
                  <InfoTip hover label={t('patches.previewInfo')} className="shrink-0">
                    <span id={previewNoteId}>{t('patches.previewNote')}</span>
                  </InfoTip>
                )}
              </div>
              <Switch
                label={t('patches.favouritesOnly')}
                checked={state.favouritesOnly}
                onChange={actions.setFavouritesOnly}
              />
            </div>
            {preview.loading && <Toast>{t('patches.synthLoading')}</Toast>}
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
                    {factoryRows.map(
                      ({ patch, favourite, tags, junoEdit, dx7Edit, discClicks }) => (
                        <PatchRow
                          key={patch.index}
                          index={patch.index}
                          name={patch.name}
                          bank={patch.bank}
                          showBank={showBank}
                          favourite={favourite}
                          tags={tags}
                          discClicks={discClicks}
                          junoEdit={junoEdit}
                          dx7Edit={dx7Edit}
                          playing={preview.playing === patch.index}
                          onPlay={playPatch}
                          onStop={preview.stop}
                          previewNoteId={previewNoteId}
                          knownTags={state.tags}
                          columns={columns}
                          foldId={foldId}
                          open={inspecting === patch.index}
                          onToggle={toggleDetails}
                          onFavourite={actions.toggleFavourite}
                          onSaveTags={actions.setTags}
                          onTag={actions.tag}
                          onEditJuno={changeJuno}
                          onEditDx7={changeDx7}
                        />
                      ),
                    )}
                    {userRows.map((row) => (
                      <UserPatchRow
                        key={row.slot}
                        row={row}
                        showBank={showBank}
                        columns={columns}
                        discClicks={discClicksFromZero(row.slot)}
                        store={set.state.source}
                        playing={audition.state.playing === `slot:${row.slot}`}
                        audition={audition.actions}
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
                        onEdit={editSample}
                        onFavourite={slots.actions.toggleFavourite}
                      />
                    ))}
                    {myRows.map((patch) => (
                      <MyPatchRow
                        key={patch.id}
                        patch={patch}
                        showBank={showBank}
                        columns={columns}
                        foldId={foldId}
                        playing={preview.playing === patch.id}
                        previewNoteId={previewNoteId}
                        open={inspectingMine === patch.id}
                        knownTags={mine.tags}
                        onPlay={playMine}
                        onStop={preview.stop}
                        onToggle={toggleMine}
                        onEdit={changeMine}
                        onFavourite={mine.toggleFavourite}
                        onSaveTags={mine.setTags}
                        onTag={mine.tag}
                        onRename={mine.rename}
                        onRemove={removeMine}
                      />
                    ))}
                    {tab === 'mine' && myRows.length === 0 && (
                      <tr>
                        <td colSpan={columns} className="px-2 py-3 text-muted-foreground">
                          {t(mine.patches.length === 0 ? 'patches.mine.none' : 'patches.noMatch')}
                        </td>
                      </tr>
                    )}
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
      </div>
      {libraryShown && (
        <div
          role="tabpanel"
          id={`${viewsId}-library-panel`}
          aria-labelledby={`${viewsId}-library`}
          hidden={view !== 'library'}
        >
          <Library onCopy={mine.copy} />
        </div>
      )}
    </div>
  )
}
