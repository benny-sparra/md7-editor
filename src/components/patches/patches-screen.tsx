/**
 * F4: the chosen patch over the list of them all (§7): the 258 factory patches in banks, with
 * search, favourites and tags, followed by the user patches 258–359 from the active Set, which
 * open the sample editor.
 */
import { useCallback, useEffect, useId, useMemo, useRef, useState, type CSSProperties } from 'react'
import { useTranslation } from 'react-i18next'

import { useAudition } from '@/hooks/use-audition'
import type { CardController } from '@/hooks/use-card'
import type { SetController } from '@/hooks/use-set'
import type { PatchOutput } from '@/hooks/use-patch-output'
import { usePatchPreview } from '@/hooks/use-patch-preview'
import { usePatches } from '@/hooks/use-patches'
import { useSlots } from '@/hooks/use-slots'
import type { SlotNumber } from '@/lib/card/types'
import { dx7FactoryVoice, type Dx7Voice } from '@/lib/patches/dx7'
import { FACTORY_PATCHES, type PatchBank } from '@/lib/patches/factory'
import { junoFactoryPatch, type JunoPatch } from '@/lib/patches/juno'
import { PATCH_BANK_LABEL_KEYS, discClicksFromZero, patchMatcher } from '@/lib/patches/search'
import { factoryPatchWire, silentPatch } from '@/lib/patches/wire'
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
import { Dx7Art, JunoArt, NowPlaying, SampleArt, WaveArt } from './now-playing'
import { PatchDetails, type DetailsTab } from './patch-details'
import type { KeyboardPatch } from './patch-keyboard'
import { UserPatchRow, type FilledSlotRow } from './user-patch-row'

const BANKS = Object.keys(PATCH_BANK_LABEL_KEYS) as PatchBank[]
const TABS = ['all', ...BANKS, 'user'] as const
type Tab = (typeof TABS)[number]

/** The patch shown until another is chosen, which is also the keyboard's first. */
const FIRST_PATCH = FACTORY_PATCHES[0].index

export function PatchesScreen({
  card,
  set,
  keyboardPatch,
  output,
  onKeyboardPatch,
}: {
  card: CardController
  set: SetController
  /** What the floating keyboard plays: the patch to show first, if any. */
  keyboardPatch: KeyboardPatch | null
  output: PatchOutput
  /** Tells the floating keyboard what to play. */
  onKeyboardPatch: (patch: KeyboardPatch | null) => void
}) {
  const { t } = useTranslation()
  const { state, actions } = usePatches()
  const preview = usePatchPreview()
  const slots = useSlots(set)
  const audition = useAudition()
  // The user patches tab, which isn't a factory bank.
  const [userTab, setUserTab] = useState(false)
  // The open sample editor's close, which asks first about an unsaved edit.
  const closeEditor = useRef<() => void>(null)
  // While another patch is being picked: whether the sample editor has agreed to close.
  const leaving = useRef<'asked' | 'closed' | null>(null)
  // The patch shown over the list. It differs from the keyboard's when it's a sample slot.
  const [shown, setShown] = useState(keyboardPatch?.id ?? FIRST_PATCH)
  const shownNow = useRef(shown)
  const editButton = useRef<HTMLButtonElement>(null)
  // Whether the shown patch's editor is out, and on which tab: it keeps the tab while it shuts.
  const [details, setDetails] = useState({
    id: shown,
    tab: 'settings' as DetailsTab,
    open: false,
  })
  // The factory patch the keyboard plays: the last one played, opened or changed.
  const [chosen, setChosen] = useState(shown)
  const chosenPatch = FACTORY_PATCHES.find((patch) => patch.index === chosen)
  const chosenSilent = chosenPatch
    ? silentPatch(chosenPatch, actions.edits(chosenPatch.index))
    : null
  /**
   * Shows a patch over the list. An open editor stays open, on the new patch; a sample's asks
   * first about an unsaved edit, and the patch then stays until it's closed.
   */
  const show = useCallback((id: number, tab?: DetailsTab) => {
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
    setDetails((current) => ({
      id,
      tab: tab ?? (leavingSample ? 'settings' : current.tab),
      open: tab !== undefined || leavingSample || current.open,
    }))
    return true
  }, [])
  /** Picked from the list, or from its menu with a tab to edit on. */
  const pickSlot = useCallback(
    (slot: SlotNumber, tab?: DetailsTab) => {
      // The editor opens over the list, so focus goes to the button that shuts it.
      if (show(slot, tab) && tab) editButton.current?.focus()
    },
    [show],
  )
  const pick = useCallback(
    (id: number, tab?: DetailsTab) => {
      if (!show(id, tab)) return
      setChosen(id)
      if (tab) editButton.current?.focus()
    },
    [show],
  )
  /** Playing a patch shows it too, unless that would interrupt editing a sample. */
  const follow = useCallback(
    (id: number) => {
      if (closeEditor.current === null) show(id)
    },
    [show],
  )
  const { play } = preview
  const { toMd7, open: openMd7 } = output
  // The MD-7 can't play an edit, so a patch being edited always plays in the browser.
  const playOnMd7 = toMd7 && !details.open
  const playPatch = useCallback(
    (index: number, wire: string) => {
      setChosen(index)
      follow(index)
      void play(index, playOnMd7 ? () => openMd7(index) : wire)
    },
    [play, follow, playOnMd7, openMd7],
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
  const { playSlot } = audition.actions
  const { source } = set.state
  const playUser = useCallback(
    (row: FilledSlotRow) => {
      follow(row.slot)
      if (source) void playSlot(source, row.record)
    },
    [follow, playSlot, source],
  )
  const { stop } = preview
  // A phrase ends when Play is about to go somewhere else.
  useEffect(() => stop, [toMd7, stop])
  const silentNote =
    chosenPatch && chosenSilent
      ? t(`patches.silent.${chosenSilent}`, { name: chosenPatch.name })
      : null
  const { edits } = actions
  useEffect(() => {
    onKeyboardPatch(
      chosenPatch
        ? {
            id: chosenPatch.index,
            name: chosenPatch.name,
            wire: () => factoryPatchWire(chosenPatch, edits(chosenPatch.index)),
            silent: silentNote,
            onPlay: stop,
          }
        : null,
    )
  }, [chosen, chosenPatch, silentNote, edits, stop, onKeyboardPatch])
  const tabsId = useId()
  const previewNoteId = useId()
  const previewNote = t(playOnMd7 ? 'patches.previewNoteMd7' : 'patches.previewNote')
  const listTitleId = useId()
  const [error, dismissError] = useDismissable(state.error ?? preview.error)
  const [slotError, dismissSlotError] = useDismissable(slots.state.error)
  const tab: Tab = userTab ? 'user' : (state.bank ?? 'all')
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
  const userRows = tab === 'all' || tab === 'user' ? userMatches : []
  const factoryRows = userTab ? [] : state.results

  const shownSlot = filled.find((row) => row.slot === shown)
  // The first patch stands in for one that has gone, such as a slot of another Set.
  const shownFactory = state.rowOf(
    FACTORY_PATCHES.find((patch) => patch.index === shown) ?? FACTORY_PATCHES[0],
  )
  const shownId = shownSlot?.slot ?? shownFactory.patch.index
  const editing = details.open && details.id === shownId
  const closeDetails = () => {
    setDetails({ ...details, open: false })
    editButton.current?.focus()
  }
  const list = useRef<HTMLUListElement>(null)
  // Stepping can leave the shown patch out of the list's view.
  useEffect(() => {
    const row = list.current?.querySelector('[aria-current]')?.closest('li')
    if (!list.current || !row) return
    const { scrollTop, clientHeight } = list.current
    const end = row.offsetTop + row.offsetHeight
    if (row.offsetTop < scrollTop) list.current.scrollTop = row.offsetTop
    else if (end > scrollTop + clientHeight) list.current.scrollTop = end - clientHeight
  }, [shownId])
  const [steppedTo, setSteppedTo] = useState('')
  /** Shows the patch before or after this one in the list, round its ends, and keeps playing. */
  const step = (by: -1 | 1) => {
    // A search that finds nothing leaves the factory patches to step through.
    const rows =
      factoryRows.length + userRows.length > 0
        ? [...factoryRows, ...userRows]
        : FACTORY_PATCHES.map(state.rowOf)
    const idOf = (row: (typeof rows)[number]) => ('slot' in row ? row.slot : row.patch.index)
    const at = rows.findIndex((row) => idOf(row) === shownId)
    const next =
      rows[at < 0 ? (by > 0 ? 0 : rows.length - 1) : (at + by + rows.length) % rows.length]
    if (!show(idOf(next))) return
    const wasPlaying =
      preview.playing !== null || (audition.state.playing?.startsWith('slot:') ?? false)
    preview.stop()
    audition.actions.stop()
    if ('slot' in next) {
      setSteppedTo(`${next.displayName ?? next.record.file}, ${numberOf(next.slot)}`)
      if (wasPlaying) playUser(next)
      return
    }
    const { patch, junoEdit, dx7Edit } = next
    const own = { juno: junoEdit, dx7: dx7Edit }
    setSteppedTo(`${patch.name}, ${numberOf(patch.index)}`)
    setChosen(patch.index)
    if (wasPlaying && silentPatch(patch, own) === null) {
      playPatch(patch.index, factoryPatchWire(patch, own))
    }
  }
  const panelProps = {
    editing,
    onStep: step,
    editRef: editButton,
    // A sample's editor asks first about an unsaved edit.
    onEdit: () =>
      editing
        ? (closeEditor.current ?? closeDetails)()
        : setDetails({ id: shownId, tab: 'settings', open: true }),
  }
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
          favourite={shownSlot.favourite}
          onFavourite={() => void slots.actions.toggleFavourite(slot)}
          editLabel={t('patches.now.editSample')}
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
            // The row it slides out from shuts it.
            hideClose
            // Not while it shuts, when there's nothing left to ask about.
            closeRef={editing ? closeEditor : undefined}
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
        // The Tags tab shows them instead while it's open.
        tags={
          editing && (!hasSettings || details.tab === 'tags') ? null : chips(name, tags, tagThis)
        }
        silent={silent && t(`patches.silent.${silent}`, { name })}
        favourite={shownFactory.favourite}
        onFavourite={() => void actions.toggleFavourite(index)}
        editLabel={t(hasSettings ? 'patches.now.editSound' : 'patches.now.editTags')}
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
          tab={hasSettings ? details.tab : 'tags'}
          onTab={(next) => setDetails({ id: index, tab: next, open: true })}
        />
      </NowPlaying>
    )
  }
  /** A patch's tags, each with a button to take it off. */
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
    tab === 'user' && filled.length === 0
      ? t('patches.noUserPatches')
      : factoryRows.length + userRows.length === 0
        ? t('patches.noMatch')
        : null
  // What choosing each tab would show, so while searching the counts say where the matches are.
  const sizes: Record<Tab, number | null> = {
    ...state.counts,
    all: BANKS.reduce((sum, bank) => sum + state.counts[bank], 0) + userMatches.length,
    user: ready ? userMatches.length : null,
  }

  return (
    <div className="flex flex-1 flex-col gap-4">
      <h2 className="sr-only">{t('patches.title')}</h2>
      <span id={previewNoteId} hidden>
        {previewNote}
      </span>
      <span role="status" className="sr-only">
        {steppedTo}
      </span>
      {nowPlaying()}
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
              if (state.query.trim() === '' && next.trim() !== '') setUserTab(false)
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
            setUserTab(next === 'user')
            actions.setBank(next === 'user' || next === 'all' ? null : next)
          }}
          items={TABS.map((name) => ({
            id: name,
            label: (
              <>
                {name === 'all'
                  ? t('patches.allBanks')
                  : name === 'user'
                    ? t('patches.bank.user')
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
          role="tabpanel"
          id={`${tabsId}-${tab}-panel`}
          aria-labelledby={`${tabsId}-${tab}`}
          className="mt-3 flex min-w-0 flex-col gap-2"
        >
          <div className="flex flex-wrap items-center justify-end gap-4">
            <div className="mr-auto flex items-center gap-1">
              <p role="status" className="text-sm text-muted-foreground">
                {t('patches.count', {
                  count: factoryRows.length + userRows.length,
                })}
              </p>
              {/* The User bank is the set's sample slots, which more modes use than the factory patches. */}
              {tab === 'user' ? (
                <ModeSignpost data="slots" />
              ) : (
                <InfoTip hover label={t('patches.previewInfo')} className="shrink-0">
                  {previewNote}
                </InfoTip>
              )}
            </div>
            <Switch
              label={t('patches.favouritesOnly')}
              checked={state.favouritesOnly}
              onChange={actions.setFavouritesOnly}
            />
          </div>
          {tab === 'user' && !ready ? (
            <NeedsSet />
          ) : nothing ? (
            <p className="py-3 text-sm text-muted-foreground">{nothing}</p>
          ) : (
            // The list scrolls by itself, so the chosen patch stays in view over it.
            <ul
              key={tab}
              ref={list}
              aria-label={t('patches.list')}
              // Two columns read down one and then the next, so the rows are counted out.
              style={
                {
                  '--rows': Math.ceil((factoryRows.length + userRows.length) / 2),
                } as CSSProperties
              }
              className="relative -m-1 grid max-h-[65dvh] gap-1.5 overflow-y-auto p-1 motion-safe:animate-enter lg:grid-flow-col lg:grid-cols-2 lg:grid-rows-[repeat(var(--rows),auto)]"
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
            </ul>
          )}
          {tab === 'all' && !ready && (
            <p className="text-sm text-muted-foreground">{t('patches.userNeedsCard')}</p>
          )}
        </div>
      </Panel>
    </div>
  )
}
