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
import type { ChosenPatch, PatchOutput } from '@/hooks/use-patch-output'
import { usePatchPreview } from '@/hooks/use-patch-preview'
import { usePatches } from '@/hooks/use-patches'
import { useSampleNotes } from '@/hooks/use-sample-notes'
import { useSetSamples } from '@/hooks/use-set-samples'
import { useSlots } from '@/hooks/use-slots'
import { ownValue } from '@/lib/own-value'
import { dx7FactoryVoice, type Dx7Voice } from '@/lib/patches/dx7'
import { FACTORY_PATCHES, type PatchBank } from '@/lib/patches/factory'
import { junoFactoryPatch, type JunoPatch } from '@/lib/patches/juno'
import { PATCH_BANK_LABEL_KEYS, discClicksFromZero, patchMatcher } from '@/lib/patches/search'
import { factoryPatchWire, silentPatch } from '@/lib/patches/wire'
import { cn } from '@/lib/utils'
import { CardError } from '@/components/card/card-gate'
import { NeedsSet } from '@/components/sets/needs-set'
import { useSetUndo } from '@/components/sets/set-undo'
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
import { Dx7Art, JunoArt, NowPlaying, SAMPLE_EDITOR_SIZE, SampleArt, WaveArt } from './now-playing'
import { PatchTags } from './patch-tags'
import { previewNoteKey, type KeySound } from './patch-keys'
import { SavePatches } from './save-patches'
import { PatchReset } from './patch-reset'
import { SynthKeys } from './synth-keys'
import { UserPatchRow, type FilledSlotRow } from './user-patch-row'

const BANKS = Object.keys(PATCH_BANK_LABEL_KEYS) as PatchBank[]
const TABS = ['all', ...BANKS, 'user'] as const
type Tab = (typeof TABS)[number]

/** One array, so the rows of untagged patches needn't render again. */
const NO_TAGS: readonly string[] = []

/** The patch shown until another is chosen, which is also the keyboard's first. */
const FIRST_PATCH = FACTORY_PATCHES[0].index

export function PatchesScreen({
  card,
  set,
  chosenPatch: lastChosen,
  output,
  onChoosePatch,
}: {
  card: CardController
  set: SetController
  /** The patch chosen on the last visit, to show first. */
  chosenPatch: ChosenPatch | null
  output: PatchOutput
  /** Says which patch to keep loaded on the MD-7 and show on the next visit. */
  onChoosePatch: (patch: ChosenPatch) => void
}) {
  const { t } = useTranslation()
  const { state, actions } = usePatches()
  const preview = usePatchPreview()
  const slots = useSlots(set)
  const { samples, reload: reloadTags } = useSetSamples(set)
  const audition = useAudition()
  const sampleNotes = useSampleNotes()
  const [sampleError, dismissSampleError] = useDismissable(sampleNotes.error)
  // The user patches tab, which isn't a factory bank.
  const [userTab, setUserTab] = useState(false)
  // The open sample editor's close, which asks first about an unsaved edit.
  const closeEditor = useRef<() => void>(null)
  // The open settings, which take focus after a reset.
  const settings = useRef<HTMLElement>(null)
  // The patch shown over the list. It differs from the chosen one when it's a sample slot.
  const [shown, setShown] = useState(lastChosen?.id ?? FIRST_PATCH)
  const editButton = useRef<HTMLButtonElement>(null)
  // Whether the shown patch's editor is open.
  const [details, setDetails] = useState({
    id: shown,
    open: false,
  })
  // The factory patch to keep loaded on the MD-7: the last one played, opened or changed.
  const [chosen, setChosen] = useState(shown)
  const chosenPatch = FACTORY_PATCHES.find((patch) => patch.index === chosen)
  const chosenSilent = chosenPatch
    ? silentPatch(chosenPatch, actions.edits(chosenPatch.index))
    : null
  /** Shows a patch over the list. */
  const show = useCallback((id: number) => {
    setShown(id)
    setDetails((current) => ({ id, open: current.open && current.id === id }))
  }, [])
  /** Picked from the list. */
  const pick = useCallback(
    (id: number) => {
      show(id)
      setChosen(id)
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
  // Older firmware can't play an edit until it's on its card, so there a patch being edited plays
  // in the browser.
  const shownBank = FACTORY_PATCHES.find((patch) => patch.index === shown)?.bank
  const nothingToEdit = shownBank === 'piano' || shownBank === 'amyboard'
  const playOnMd7 = toMd7 && (output.live || !details.open || nothingToEdit)
  const playPatch = useCallback(
    (index: number, wire: string) => {
      setChosen(index)
      follow(index)
      void play(index, playOnMd7 ? () => openMd7({ id: index, wire }) : wire)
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
  const { edits } = actions
  const isSilent = chosenSilent !== null
  const chosenWire =
    chosenPatch && (chosenPatch.bank === 'juno106' || chosenPatch.bank === 'dx7')
      ? factoryPatchWire(chosenPatch, edits(chosen))
      : null
  useEffect(
    () => onChoosePatch({ id: chosen, wire: chosenWire, silent: isSilent }),
    [chosen, chosenWire, isSilent, onChoosePatch],
  )
  /** Every patch with a version of the user's own, for the card. */
  const editedPatches = () =>
    FACTORY_PATCHES.flatMap((patch) => {
      const own = edits(patch.index)
      if (!own.juno && !own.dx7) return []
      return { index: patch.index, name: patch.name, wire: factoryPatchWire(patch, own) }
    })
  const tabsId = useId()
  const previewNoteId = useId()
  const previewNote = t(previewNoteKey(output, playOnMd7))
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
  const { files } = set.state
  /** The tags of the Library sample in a user patch's slot, if its file is one. */
  const userTags = useCallback(
    (file: string) => samples.get(ownValue(files, file.toLowerCase()) ?? '')?.tags ?? NO_TAGS,
    [samples, files],
  )
  const userMatches = useMemo(() => {
    const matches = patchMatcher(state.query)
    return filled.filter(
      (row) =>
        (!state.favouritesOnly || row.favourite) &&
        matches(row.slot, row.displayName, row.record.file, ...userTags(row.record.file)),
    )
  }, [filled, state.query, state.favouritesOnly, userTags])
  const userRows = tab === 'all' || tab === 'user' ? userMatches : []
  const factoryRows = userTab ? [] : state.results

  const shownSlot = filled.find((row) => row.slot === shown)
  // The first patch stands in for one that has gone, such as a slot of another Set.
  const shownFactory = state.rowOf(
    FACTORY_PATCHES.find((patch) => patch.index === shown) ?? FACTORY_PATCHES[0],
  )
  const shownId = shownSlot?.slot ?? shownFactory.patch.index
  const editing = details.open && details.id === shownId
  // Only for a slot's editor: patches aren't in the Set.
  const undo = useSetUndo(set, { editing: editing ? (shownSlot?.slot ?? null) : null })
  /** Closes the editor. An unsaved edit has been let go by now. */
  const closeDetails = () => {
    audition.actions.stop()
    setDetails({ ...details, open: false })
    editButton.current?.focus()
  }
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
    show(idOf(next))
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
  const notices = (
    <>
      {undo.notice}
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
      {sampleError && (
        <Toast tone="error" onDismiss={dismissSampleError}>
          {errorMessage(t, sampleError)}
        </Toast>
      )}
    </>
  )
  const panelProps = {
    editing,
    onStep: step,
    stepLabels: { previous: t('patches.now.previous'), next: t('patches.now.next') },
    noEditLabel: t('patches.now.noSettings'),
    editRef: editButton,
    onEdit: () => setDetails({ id: shownId, open: true }),
    // A sample's editor asks first about an unsaved edit.
    onDismiss: () => (closeEditor.current ?? closeDetails)(),
    onClose: closeDetails,
    notices,
  }
  /**
   * The keys under the wave. They play what it shows, ending whatever Play started. The computer
   * keys still play them from its editor.
   */
  const keysFor = (name: string, sound: KeySound) => (
    <SynthKeys
      name={name}
      output={output}
      sound={{
        ...sound,
        onPlay: () => {
          preview.stop()
          audition.actions.stop()
          sound.onPlay?.()
        },
      }}
    />
  )
  const numberOf = (index: number) => t('patches.now.number', { number: index })

  const nowPlaying = () => {
    if (shownSlot) {
      const { slot, record } = shownSlot
      const name = shownSlot.displayName ?? record.file
      const sound: KeySound = {
        silent: null,
        destination: `slot:${slot}`,
        // Samples are heard only in the browser, whatever the switch says.
        to: () => async () =>
          source && sampleNotes.open(source, record, ownValue(files, record.file.toLowerCase())),
      }
      return (
        <NowPlaying
          {...panelProps}
          name={name}
          facts={[t('patches.bank.user'), numberOf(slot)]}
          art={<SampleArt set={set} row={shownSlot} />}
          silent={null}
          favourite={shownSlot.favourite}
          onFavourite={() => void slots.actions.toggleFavourite(slot)}
          controls={keysFor(name, sound)}
          editor={{ className: SAMPLE_EDITOR_SIZE }}
          editLabel={t('patches.now.editSample')}
        >
          <TrimEditor
            key={slot}
            set={set}
            record={record}
            wav={shownSlot.wav}
            rows={slots.state.rows}
            actions={slots.actions}
            undo={undo}
            audition={audition}
            onTagged={reloadTags}
            onClose={closeDetails}
            closeRef={closeEditor}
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
    const why = silent && t(`patches.silent.${silent}`, { name })
    const art = juno ? (
      <JunoArt patch={juno} />
    ) : dx7 ? (
      <Dx7Art voice={dx7Edit ?? dx7} />
    ) : (
      <WaveArt />
    )
    const wire = factoryPatchWire(patch, { juno: junoEdit, dx7: dx7Edit })
    const sound: KeySound = {
      silent: why,
      destination: `${playOnMd7 ? 'md7' : 'browser'}:${index}`,
      to: () => (playOnMd7 ? () => openMd7({ id: index, wire }) : wire),
      onPlay: () => setChosen(index),
    }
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
        art={art}
        tags={
          <PatchTags
            key={index}
            name={name}
            tags={tags}
            known={state.tags}
            onTag={(given, on) => actions.tag(index, given, on)}
          />
        }
        silent={why}
        controls={keysFor(name, sound)}
        editor={{
          className: 'w-[min(72rem,calc(100vw-1rem))]',
          art,
          actions: (
            <PatchReset
              name={name}
              edited={junoEdit !== null || dx7Edit !== null}
              onReset={() => void (juno ? changeJuno(index, null) : changeDx7(index, null))}
              panel={settings}
            />
          ),
        }}
        favourite={shownFactory.favourite}
        onFavourite={() => void actions.toggleFavourite(index)}
        editLabel={t('patches.now.editSound')}
        onEdit={hasSettings ? panelProps.onEdit : null}
      >
        {juno ? (
          <JunoPanel
            key={index}
            index={index}
            name={name}
            edit={junoEdit}
            onChange={(next) => void changeJuno(index, next)}
            ref={settings}
          />
        ) : dx7 ? (
          <Dx7Editor
            key={index}
            original={dx7}
            name={name}
            edit={dx7Edit}
            onChange={(voice) => void changeDx7(index, voice)}
            ref={settings}
          />
        ) : null}
      </NowPlaying>
    )
  }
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
      <CardError card={card} />
      <Panel
        title={t('patches.list')}
        labelledBy={listTitleId}
        stickyHeader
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
              // Searching from far down a long list shows the matches from the first.
              const panel = event.currentTarget.closest('section')
              if (panel && panel.getBoundingClientRect().top < 0) panel.scrollIntoView()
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
                  <span className="ml-1.5 inline-block font-mono font-normal tracking-normal opacity-85">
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
            <SavePatches card={card} edited={editedPatches} disabled={state.loading} />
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
            <ul
              key={tab}
              aria-label={t('patches.list')}
              // Two columns read down one and then the next, so the rows are counted out.
              style={
                {
                  '--rows': Math.ceil((factoryRows.length + userRows.length) / 2),
                } as CSSProperties
              }
              className="grid gap-1.5 motion-safe:animate-enter lg:grid-flow-col lg:grid-cols-2 lg:grid-rows-[repeat(var(--rows),auto)]"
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
                  onPlay={playPatch}
                  onStop={preview.stop}
                  onPick={pick}
                  onFavourite={actions.toggleFavourite}
                />
              ))}
              {userRows.map((row) => (
                <UserPatchRow
                  key={row.slot}
                  row={row}
                  tags={userTags(row.record.file)}
                  showBank={showBank}
                  discClicks={discClicksFromZero(row.slot)}
                  current={shownId === row.slot}
                  playing={audition.state.playing === `slot:${row.slot}`}
                  onPlay={playUser}
                  onStop={audition.actions.stop}
                  onPick={show}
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
