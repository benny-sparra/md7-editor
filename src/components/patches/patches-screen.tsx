/**
 * F4: the chosen patch over the list of them all (§7): the 258 factory patches in banks, with
 * search, favourites and tags, followed by the user patches 258–359 from the active Set, which
 * open the sample editor, and My patches, the voices the user has copied from the DX7 libraries.
 */
import { memo, useCallback, useEffect, useId, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { useAudition } from '@/hooks/use-audition'
import { useMyPatches } from '@/hooks/use-my-patches'
import type { CardController } from '@/hooks/use-card'
import type { SetController } from '@/hooks/use-set'
import { usePatchPreview } from '@/hooks/use-patch-preview'
import { usePatches } from '@/hooks/use-patches'
import { useSlots } from '@/hooks/use-slots'
import type { SlotNumber } from '@/lib/card/types'
import { dx7FactoryVoice, type Dx7Voice } from '@/lib/patches/dx7'
import { FACTORY_PATCHES, type PatchBank } from '@/lib/patches/factory'
import { junoFactoryPatch, type JunoPatch } from '@/lib/patches/juno'
import { PATCH_BANK_LABEL_KEYS, discClicksFromZero, patchMatcher } from '@/lib/patches/search'
import { factoryPatchWire, silentPatch } from '@/lib/patches/wire'
import { matchesEveryWord, searchWords } from '@/lib/text-search'
import { cn } from '@/lib/utils'
import { CardError } from '@/components/card/card-gate'
import { NeedsSet } from '@/components/sets/needs-set'
import { RemovableTags } from '@/components/samples/removable-tags'
import { TrimEditor } from '@/components/samples/trim-editor'
import { errorMessage, tKey } from '@/components/messages'
import { ModeSignpost } from '@/components/ui/mode-signpost'
import { inputClass, Panel } from '@/components/ui/controls'
import { InfoTip } from '@/components/ui/info-tip'
import { Rocker } from '@/components/ui/rocker'
import { Switch } from '@/components/ui/switch'
import { Toast, useDismissable } from '@/components/ui/toast'
import { Dx7Editor } from './dx7-editor'
import { FactoryPatchRow } from './factory-patch-row'
import { JunoPanel } from './juno-panel'
import { LibraryView } from './library-view'
import { MyPatchRow, myPatchWire, voiceOf } from './my-patch-row'
import { Dx7Art, JunoArt, NowPlaying, SampleArt, WaveArt } from './now-playing'
import { PatchDetails, type DetailsTab } from './patch-details'
import type { KeyboardPatch, PatchId } from './patch-keyboard'
import { UserPatchRow, type FilledSlotRow } from './user-patch-row'
import { ViewTabs } from '@/components/ui/view-tabs'

const BANKS = Object.keys(PATCH_BANK_LABEL_KEYS) as PatchBank[]
const TABS = ['all', ...BANKS, 'user', 'mine'] as const
type Tab = (typeof TABS)[number]

/** The screen's views: the MD-7's own patches and the sound library. */
const VIEWS = ['factory', 'library'] as const
type View = (typeof VIEWS)[number]

/** The patch shown until another is chosen, which is also the keyboard's first. */
const FIRST_PATCH = FACTORY_PATCHES[0].index

/** Mounted once and left alone while the factory list changes beside it. */
const Library = memo(LibraryView)

export function PatchesScreen({
  card,
  set,
  initialPatch = FIRST_PATCH,
  onKeyboardPatch,
}: {
  card: CardController
  set: SetController
  /** The patch to show first: the one the floating keyboard plays. */
  initialPatch?: PatchId | undefined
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
  const tabPanel = useRef<HTMLDivElement>(null)
  // The open sample editor's close, which asks first about an unsaved edit.
  const closeEditor = useRef<() => void>(null)
  // While another patch is being picked: whether the sample editor has agreed to close.
  const leaving = useRef<'asked' | 'closed' | null>(null)
  const editButton = useRef<HTMLButtonElement>(null)
  // The patch shown over the list. It differs from the keyboard's when it's a sample slot.
  const [shown, setShown] = useState<PatchId>(initialPatch)
  const shownNow = useRef(shown)
  // The patch whose editor is folded out, and on which tab.
  const [details, setDetails] = useState<{ id: PatchId; tab: DetailsTab } | null>(null)
  // The patch the keyboard plays: the last one played, opened or changed. A factory patch's
  // number, or the id of one of the user's own.
  const [chosen, setChosen] = useState<number | string | null>(null)
  const chosenMine = mine.patches.find((patch) => patch.id === chosen)
  const chosenPatch = FACTORY_PATCHES.find((patch) => patch.index === chosen)
  const chosenSilent = chosenPatch
    ? silentPatch(chosenPatch, actions.edits(chosenPatch.index))
    : null
  /**
   * Shows a patch over the list. An open editor stays open, on the new patch; a sample's asks
   * first about an unsaved edit, and the patch then stays until it's closed.
   */
  const show = useCallback((id: PatchId, tab?: DetailsTab) => {
    const leavingSample = closeEditor.current !== null && shownNow.current !== id
    if (leavingSample) {
      leaving.current = 'asked'
      closeEditor.current?.()
      const closed = (leaving.current as string) === 'closed'
      leaving.current = null
      if (!closed) return false
    }
    shownNow.current = id
    setShown(id)
    setDetails((current) => {
      const next = tab ?? (leavingSample ? 'settings' : current?.tab)
      return next ? { id, tab: next } : null
    })
    return true
  }, [])
  /** Picked from the list, or from its menu with a tab to edit on. */
  const pickSlot = useCallback(
    (slot: SlotNumber, tab?: DetailsTab) => {
      // The editor opens over the list, so focus goes to the button that closes it.
      if (show(slot, tab) && tab) editButton.current?.focus()
    },
    [show],
  )
  const pick = useCallback(
    (id: number | string, tab?: DetailsTab) => {
      if (!show(id, tab)) return
      setChosen(id)
      if (tab) editButton.current?.focus()
    },
    [show],
  )
  /** Playing a patch shows it too, unless that would interrupt editing a sample. */
  const follow = useCallback(
    (id: PatchId) => {
      if (closeEditor.current === null) show(id)
    },
    [show],
  )
  const { play } = preview
  const playPatch = useCallback(
    (index: number, wire: string) => {
      setChosen(index)
      follow(index)
      void play(index, wire)
    },
    [play, follow],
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
      follow(id)
      void play(id, wire)
    },
    [play, follow],
  )
  const { playSlot } = audition.actions
  const { source } = set.state
  const playUser = useCallback(
    (row: FilledSlotRow) => {
      follow(row.slot)
      if (source) void playSlot(source, row.record)
    },
    [follow, playSlot, source],
  )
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
            id: chosenMine.id,
            name: chosenMine.name,
            md7: null,
            wire: () => myPatchWire(getMine(chosenMine.id) ?? chosenMine),
            silent: null,
            onPlay: stop,
          }
        : chosenPatch
          ? {
              id: chosenPatch.index,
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
  const listTitleId = useId()
  const [error, dismissError] = useDismissable(state.error ?? mine.error ?? preview.error)
  const [slotError, dismissSlotError] = useDismissable(slots.state.error)
  const tab: Tab = ownTab ?? state.bank ?? 'all'
  const showBank = tab === 'all'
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

  const shownSlot = filled.find((row) => row.slot === shown)
  const shownMine = mine.patches.find((patch) => patch.id === shown)
  // The first patch stands in for one that has gone, such as a slot of another Set.
  const shownFactory = state.rowOf(
    FACTORY_PATCHES.find((patch) => patch.index === shown) ?? FACTORY_PATCHES[0],
  )
  const shownId: PatchId = shownSlot?.slot ?? shownMine?.id ?? shownFactory.patch.index
  const tabOpen = details?.id === shownId ? details.tab : null
  const closeDetails = () => {
    setDetails(null)
    editButton.current?.focus()
  }
  const panelProps = {
    editRef: editButton,
    open: tabOpen !== null,
  }
  const toggle = () => setDetails(tabOpen === null ? { id: shownId, tab: 'settings' } : null)
  const numberOf = (index: number) => t('patches.now.number', { number: index })

  const nowPlaying = () => {
    if (shownSlot) {
      const { slot, record } = shownSlot
      return (
        <NowPlaying
          {...panelProps}
          name={shownSlot.displayName ?? record.file}
          facts={[t('patches.bank.user'), numberOf(slot)]}
          art={<SampleArt set={set} row={shownSlot} />}
          silent={null}
          playing={audition.state.playing === `slot:${slot}`}
          previewNoteId={undefined}
          onPlay={() => playUser(shownSlot)}
          onStop={audition.actions.stop}
          favourite={shownSlot.favourite}
          onFavourite={() => void slots.actions.toggleFavourite(slot)}
          editLabel={t('patches.now.editSample')}
          onToggle={() =>
            // Closing goes through the editor, which asks first about an unsaved edit.
            closeEditor.current ? closeEditor.current() : toggle()
          }
        >
          <TrimEditor
            key={slot}
            set={set}
            record={record}
            wav={shownSlot.wav}
            rows={slots.state.rows}
            actions={slots.actions}
            audition={audition}
            onClose={() => {
              if (leaving.current) leaving.current = 'closed'
              else closeDetails()
            }}
            closeRef={closeEditor}
          />
        </NowPlaying>
      )
    }
    if (shownMine) {
      const { id, name, tags } = shownMine
      const original = voiceOf(shownMine.original)
      const edit = shownMine.edit ? voiceOf(shownMine.edit) : null
      const tagThis = (given: string, on: boolean) => mine.tag(id, given, on)
      return (
        <NowPlaying
          {...panelProps}
          name={name}
          facts={[t('patches.bank.mine'), ...(edit ? [t('patches.edited')] : [])]}
          art={<Dx7Art voice={edit ?? original} />}
          tags={tabOpen !== 'tags' && chips(name, tags, tagThis)}
          silent={null}
          playing={preview.playing === id}
          previewNoteId={previewNoteId}
          onPlay={() => playMine(id, myPatchWire(shownMine))}
          onStop={preview.stop}
          favourite={shownMine.favourite}
          onFavourite={() => void mine.toggleFavourite(id)}
          editLabel={t('patches.now.editSound')}
          onToggle={toggle}
        >
          <PatchDetails
            key={id}
            name={name}
            settings={
              <Dx7Editor
                original={original}
                copied
                name={name}
                edit={edit}
                onChange={(voice) => void changeMine(id, voice)}
              />
            }
            tags={tags}
            knownTags={mine.tags}
            onTag={tagThis}
            tab={tabOpen ?? 'settings'}
            onTab={(next) => setDetails({ id, tab: next })}
            onClose={closeDetails}
          />
        </NowPlaying>
      )
    }
    const { patch, tags, junoEdit, dx7Edit } = shownFactory
    const { index, name, bank } = patch
    const juno = bank === 'juno106' ? (junoEdit ?? junoFactoryPatch(index)) : null
    const dx7 = bank === 'dx7' ? dx7FactoryVoice(index) : null
    const silent = silentPatch(patch, { juno: junoEdit })
    const hasSettings = juno !== null || dx7 !== null
    const tagThis = (given: string, on: boolean) => actions.tag(index, given, on)
    return (
      <NowPlaying
        {...panelProps}
        name={name}
        facts={[
          tKey(t, PATCH_BANK_LABEL_KEYS[bank]),
          numberOf(index),
          ...(junoEdit || dx7Edit ? [t('patches.edited')] : []),
          ...(silent ? [t('patches.silent.marker')] : []),
        ]}
        art={
          juno ? <JunoArt patch={juno} /> : dx7 ? <Dx7Art voice={dx7Edit ?? dx7} /> : <WaveArt />
        }
        tags={
          tabOpen === null || (hasSettings && tabOpen === 'settings')
            ? chips(name, tags, tagThis)
            : null
        }
        silent={silent && t(`patches.silent.${silent}`, { name })}
        playing={preview.playing === index}
        previewNoteId={previewNoteId}
        onPlay={() => playPatch(index, factoryPatchWire(patch, { juno: junoEdit, dx7: dx7Edit }))}
        onStop={preview.stop}
        favourite={shownFactory.favourite}
        onFavourite={() => void actions.toggleFavourite(index)}
        editLabel={t(hasSettings ? 'patches.now.editSound' : 'patches.now.editTags')}
        onToggle={toggle}
      >
        <PatchDetails
          key={index}
          name={name}
          settings={
            juno ? (
              <JunoPanel
                index={index}
                name={name}
                edit={junoEdit}
                onChange={(next) => void changeJuno(index, next)}
              />
            ) : dx7 ? (
              <Dx7Editor
                original={dx7}
                name={name}
                edit={dx7Edit}
                onChange={(voice) => void changeDx7(index, voice)}
              />
            ) : null
          }
          tags={tags}
          knownTags={state.tags}
          onTag={tagThis}
          tab={hasSettings ? (tabOpen ?? 'settings') : 'tags'}
          onTab={(next) => setDetails({ id: index, tab: next })}
          onClose={closeDetails}
        />
      </NowPlaying>
    )
  }
  /** A patch's tags, each with a button to take it off. The Tags tab shows them instead while open. */
  const chips = (
    name: string,
    tags: readonly string[],
    onTag: (given: string, on: boolean) => Promise<number>,
  ) => (
    <RemovableTags
      tags={tags}
      label={t('patches.tagsFor', { name })}
      removeLabel={(tag) => t('patches.untagOne', { tag, name })}
      onRemove={(tag) => void onTag(tag, false)}
    />
  )
  const nothing =
    tab === 'mine' && mine.patches.length === 0
      ? t('patches.mine.none')
      : tab === 'user' && filled.length === 0
        ? t('patches.noUserPatches')
        : factoryRows.length + userRows.length + myRows.length === 0
          ? t('patches.noMatch')
          : null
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
        items={VIEWS.map((id) => ({
          id,
          label: t(`patches.view.${id}`),
        }))}
      />
      <div
        role="tabpanel"
        id={`${viewsId}-factory-panel`}
        aria-labelledby={`${viewsId}-factory`}
        hidden={view !== 'factory'}
        className="flex flex-col gap-4"
      >
        <span id={previewNoteId} hidden>
          {t('patches.previewNote')}
        </span>
        {nowPlaying()}
        <Panel
          title={t('patches.list')}
          labelledBy={listTitleId}
          actions={
            <input
              type="search"
              aria-label={t('patches.search')}
              placeholder={t('patches.search')}
              className={cn(inputClass, 'w-64 max-w-full')}
              value={state.query}
              onChange={(event) => {
                const next = event.target.value
                // A new search looks in every bank, the user's patches included.
                if (state.query.trim() === '' && next.trim() !== '') setOwnTab(null)
                actions.setQuery(next)
              }}
            />
          }
        >
          <Rocker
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
              label: (
                <>
                  {name === 'all'
                    ? t('patches.allBanks')
                    : name === 'user' || name === 'mine'
                      ? t(`patches.bank.${name}`)
                      : tKey(t, PATCH_BANK_LABEL_KEYS[name])}
                  {sizes[name] !== null && (
                    // A block of its own, so the tab is read as "User 9" and not "User9".
                    <span className="ml-1.5 inline-block font-mono font-normal tracking-normal opacity-70">
                      {sizes[name]}
                    </span>
                  )}
                </>
              ),
            }))}
          />
          {/* The bank's patches. */}
          <div
            ref={tabPanel}
            // Focused after one of the user's patches is removed, as its row is gone.
            tabIndex={-1}
            role="tabpanel"
            id={`${tabsId}-${tab}-panel`}
            aria-labelledby={`${tabsId}-${tab}`}
            className="mt-3 flex min-w-0 flex-col gap-2"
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
                    {t('patches.previewNote')}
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
            ) : nothing ? (
              <p className="py-3 text-sm text-muted-foreground">{nothing}</p>
            ) : (
              // The list scrolls by itself, so the chosen patch stays in view over it.
              <ul
                key={tab}
                aria-label={t('patches.list')}
                className="relative -m-1 grid max-h-[65dvh] gap-1.5 overflow-y-auto p-1 motion-safe:animate-enter lg:grid-cols-2"
              >
                {factoryRows.map(({ patch, favourite, tags, junoEdit, dx7Edit, discClicks }) => (
                  <FactoryPatchRow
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
                    current={shownId === patch.index}
                    playing={preview.playing === patch.index}
                    previewNoteId={previewNoteId}
                    knownTags={state.tags}
                    onPlay={playPatch}
                    onStop={preview.stop}
                    onPick={pick}
                    onFavourite={actions.toggleFavourite}
                    onSaveTags={actions.setTags}
                    onTag={actions.tag}
                  />
                ))}
                {userRows.map((row) => (
                  <UserPatchRow
                    key={row.slot}
                    row={row}
                    showBank={showBank}
                    discClicks={discClicksFromZero(row.slot)}
                    current={shownId === row.slot}
                    playing={audition.state.playing === `slot:${row.slot}`}
                    onPlay={playUser}
                    onStop={audition.actions.stop}
                    onPick={pickSlot}
                    onFavourite={slots.actions.toggleFavourite}
                  />
                ))}
                {myRows.map((patch) => (
                  <MyPatchRow
                    key={patch.id}
                    patch={patch}
                    showBank={showBank}
                    current={shownId === patch.id}
                    playing={preview.playing === patch.id}
                    previewNoteId={previewNoteId}
                    knownTags={mine.tags}
                    onPlay={playMine}
                    onStop={preview.stop}
                    onPick={pick}
                    onFavourite={mine.toggleFavourite}
                    onSaveTags={mine.setTags}
                    onTag={mine.tag}
                    onRename={mine.rename}
                    onRemove={removeMine}
                  />
                ))}
              </ul>
            )}
            {tab === 'all' && !ready && (
              <p className="text-sm text-muted-foreground">{t('patches.userNeedsCard')}</p>
            )}
          </div>
        </Panel>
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
