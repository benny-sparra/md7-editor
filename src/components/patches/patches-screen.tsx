/**
 * F4: the chosen patch over the list of them all (§7): the 258 factory patches in banks, with
 * search, favourites and tags, followed by the user patches 258–359 from the active Set, which
 * open the sample editor. A Juno-106 or DX7 patch's editor takes the place of both, at an address of
 * its own (`usePatchEdit`); this screen stays mounted, so the search and bank are as they were after.
 */
import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
} from 'react'
import { useTranslation } from 'react-i18next'

import { useAudition } from '@/hooks/use-audition'
import type { CardController } from '@/hooks/use-card'
import { useEditTransition } from '@/hooks/use-edit-transition'
import type { MonitorActions, MonitorState } from '@/hooks/use-monitor'
import type { SetController } from '@/hooks/use-set'
import type { ChosenPatch, PatchOutput } from '@/hooks/use-patch-output'
import { usePatchPreview } from '@/hooks/use-patch-preview'
import { usePatchSave } from '@/hooks/use-patch-save'
import { usePatches } from '@/hooks/use-patches'
import { useSampleNotes } from '@/hooks/use-sample-notes'
import { useSetSamples } from '@/hooks/use-set-samples'
import { useSlots } from '@/hooks/use-slots'
import { ownValue } from '@/lib/own-value'
import { dx7FactoryVoice, type Dx7Voice } from '@/lib/patches/dx7'
import { FACTORY_PATCHES, type PatchBank } from '@/lib/patches/factory'
import { junoFactoryPatch, type JunoPatch } from '@/lib/patches/juno'
import { PATCH_BANK_LABEL_KEYS, discClicksFromZero, patchMatcher } from '@/lib/patches/search'
import { factoryPatchWire, silentPatch, type PatchEdits } from '@/lib/patches/wire'
import { cn } from '@/lib/utils'
import { CardError } from '@/components/card/card-gate'
import { NeedsSet } from '@/components/sets/needs-set'
import { useSetUndo } from '@/components/sets/set-undo'
import { TrimEditor } from '@/components/samples/trim-editor'
import { errorMessage, tKey } from '@/components/messages'
import { closePatchEdit, openPatchEdit, usePatchEdit } from '@/components/shell/route'
import { ModeSignpost } from '@/components/ui/mode-signpost'
import { inputClass, Panel } from '@/components/ui/controls'
import { InfoTip } from '@/components/ui/info-tip'
import { Rocker } from '@/components/ui/rocker'
import { Switch } from '@/components/ui/switch'
import { Toast, useDismissable } from '@/components/ui/toast'
import { Dx7Editor } from './dx7-editor'
import { FactoryPatchRow } from './factory-patch-row'
import { JunoPanel } from './juno-panel'
import { useMatchCard } from './match-card'
import { Dx7Art, JunoArt, NowPlaying, SAMPLE_EDITOR_SIZE, SampleArt, WaveArt } from './now-playing'
import { PatchTags } from './patch-tags'
import { previewNoteKey, type KeySound } from './patch-keys'
import { PatchEditor } from './patch-editor'
import { PatchSaveButton } from './patch-save'
import { SynthKeys } from './synth-keys'
import { UserPatchRow, type FilledSlotRow } from './user-patch-row'

const BANKS = Object.keys(PATCH_BANK_LABEL_KEYS) as PatchBank[]
const TABS = ['all', ...BANKS, 'user'] as const
type Tab = (typeof TABS)[number]

/** One array, so the rows of untagged patches needn't render again. */
const NO_TAGS: readonly string[] = []

/** The patch shown until another is chosen, which is also the keyboard's first. */
const FIRST_PATCH = FACTORY_PATCHES[0].index

/** `map` with nothing at `index`. */
function without<T>(map: ReadonlyMap<number, T>, index: number): ReadonlyMap<number, T> {
  return map.has(index) ? new Map([...map].filter(([key]) => key !== index)) : map
}

/** What the user has made of a patch: its settings, and its name where that's theirs too. */
type OwnPatch = PatchEdits & { name: string | null }

/** Whether a patch has settings to edit. */
const hasSettings = (bank: PatchBank | undefined) => bank === 'juno106' || bank === 'dx7'

export function PatchesScreen({
  card,
  set,
  chosenPatch: lastChosen,
  output,
  monitor,
  onChoosePatch,
}: {
  card: CardController
  set: SetController
  /** The patch chosen on the last visit, to show first. */
  chosenPatch: ChosenPatch | null
  output: PatchOutput
  monitor: { state: MonitorState; actions: MonitorActions }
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
  // The synth patch open in the editor, which the address says. One it can't open shows the list.
  const address = usePatchEdit()
  const opened = useEditTransition(
    FACTORY_PATCHES.find((patch) => patch.index === address && hasSettings(patch.bank))?.index,
  )
  const inEditor = opened !== undefined
  // The patch shown over the list. It differs from the chosen one when it's a sample slot.
  const [shown, setShown] = useState(opened ?? lastChosen?.id ?? FIRST_PATCH)
  const editButton = useRef<HTMLButtonElement>(null)
  const list = useRef<HTMLUListElement>(null)
  // The keys' octave, which the list and the editor share.
  const [octave, setOctave] = useState(0)
  // Whether the shown sample's editor is open.
  const [details, setDetails] = useState({
    id: shown,
    open: false,
  })
  // The factory patch to keep loaded on the MD-7: the last one played, opened or changed.
  const [chosen, setChosen] = useState(shown)
  // The browser's Back and Forward can open another patch.
  const [lastOpened, setLastOpened] = useState(opened)
  if (opened !== lastOpened) {
    setLastOpened(opened)
    if (opened !== undefined) {
      setShown(opened)
      setChosen(opened)
    }
  }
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
  const playOnMd7 = toMd7 && (output.live || !inEditor)
  const playPatch = useCallback(
    (index: number, wire: string) => {
      setChosen(index)
      follow(index)
      void play(index, playOnMd7 ? () => openMd7({ id: index, wire }) : wire)
    },
    [play, follow, playOnMd7, openMd7],
  )
  // What each patch was before it was last reset, until it's changed again.
  const [beforeReset, setBeforeReset] = useState<ReadonlyMap<number, OwnPatch>>(new Map())
  const { editJuno, editDx7 } = actions
  const renamePatch = (index: number, name: string) => {
    setBeforeReset((current) => without(current, index))
    void actions.rename(index, name)
  }
  const changeJuno = useCallback(
    (index: number, patch: JunoPatch | null) => {
      setChosen(index)
      setBeforeReset((current) => without(current, index))
      return editJuno(index, patch)
    },
    [editJuno, setBeforeReset],
  )
  const changeDx7 = useCallback(
    (index: number, voice: Dx7Voice | null) => {
      setChosen(index)
      setBeforeReset((current) => without(current, index))
      return editDx7(index, voice)
    },
    [editDx7, setBeforeReset],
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
    chosenPatch && hasSettings(chosenPatch.bank)
      ? factoryPatchWire(chosenPatch, edits(chosen))
      : null
  useEffect(
    () => onChoosePatch({ id: chosen, wire: chosenWire, silent: isSilent }),
    [chosen, chosenWire, isSilent, onChoosePatch],
  )
  const save = usePatchSave({ card, monitor, patches: { state, actions } })
  const { versions } = state
  const match = useMatchCard({
    card,
    nameOf: state.nameOf,
    // Every patch with a version of the user's own.
    edited: versions.flatMap(({ index, wire }) =>
      wire === null ? [] : { index, name: state.nameOf(index), wire },
    ),
    onSaved: (edited) => {
      const wires = new Map(edited.map(({ index, wire }) => [index, wire]))
      void actions.markSaved(
        versions.map(({ index }) => ({ index, wire: wires.get(index) ?? null })),
      )
    },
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
  // The editor opens at its top, and leaves the list where it was.
  const listScroll = useRef(0)
  // Whether the editor was opened from a row of the list, which then gets focus back.
  const fromRow = useRef(false)
  const wasInEditor = useRef(inEditor)
  useLayoutEffect(() => {
    if (wasInEditor.current === inEditor) return
    wasInEditor.current = inEditor
    window.scrollTo?.(0, inEditor ? 0 : listScroll.current)
    if (inEditor) return
    // The editor may have stepped to a patch further off.
    const row = fromRow.current && list.current?.querySelector<HTMLElement>('[aria-current]')
    if (row) {
      row.focus({ preventScroll: true })
      row.scrollIntoView?.({ block: 'nearest' })
    } else editButton.current?.focus({ preventScroll: true })
  }, [inEditor])
  const { dismiss: dismissSave } = save
  const openSettings = useCallback(
    (index: number, { row = false } = {}) => {
      listScroll.current = window.scrollY
      fromRow.current = row
      dismissSave()
      openPatchEdit(index)
    },
    [dismissSave],
  )
  const openRow = useCallback((index: number) => openSettings(index, { row: true }), [openSettings])
  const openSample = (slot: number) => {
    show(slot)
    setDetails({ id: slot, open: true })
  }
  const closeSettings = () => {
    save.dismiss()
    closePatchEdit()
  }
  /** Goes back to the factory's name and settings, or takes that back. */
  const resetOf = (index: number, own: OwnPatch) => {
    const before = beforeReset.get(index)
    const edited = Boolean(own.juno ?? own.dx7 ?? own.name)
    if (!edited && !before) return null
    return {
      undo: !edited,
      run: () => {
        const to = edited ? null : before
        const { bank, name: factoryName } = FACTORY_PATCHES[index]
        const name = to?.name ?? factoryName
        void (bank === 'juno106'
          ? changeJuno(index, to?.juno ?? null)
          : changeDx7(index, to?.dx7 ?? null))
        void actions.rename(index, name)
        if (edited) setBeforeReset((current) => new Map(current).set(index, own))
        setSaid(t(edited ? 'patches.editor.wasReset' : 'patches.editor.wasUndone', { name }))
      },
    }
  }
  // The last step or reset, for screen readers.
  const [said, setSaid] = useState('')
  /** Shows the patch before or after this one in the list, round its ends, and keeps playing. */
  const step = (by: -1 | 1) => {
    // A search that finds nothing leaves the factory patches to step through.
    const listed =
      factoryRows.length + userRows.length > 0
        ? [...factoryRows, ...userRows]
        : FACTORY_PATCHES.map(state.rowOf)
    // The editor passes over what it can't open.
    const editable = listed.filter((row) => !('slot' in row) && hasSettings(row.patch.bank))
    const rows = !inEditor
      ? listed
      : editable.length > 0
        ? editable
        : FACTORY_PATCHES.filter((patch) => hasSettings(patch.bank)).map(state.rowOf)
    const idOf = (row: (typeof rows)[number]) => ('slot' in row ? row.slot : row.patch.index)
    const at = rows.findIndex((row) => idOf(row) === shownId)
    const next =
      rows[at < 0 ? (by > 0 ? 0 : rows.length - 1) : (at + by + rows.length) % rows.length]
    show(idOf(next))
    if (inEditor) openPatchEdit(idOf(next), { replace: true })
    const wasPlaying =
      preview.playing !== null || (audition.state.playing?.startsWith('slot:') ?? false)
    preview.stop()
    audition.actions.stop()
    if ('slot' in next) {
      setSaid(`${next.displayName ?? next.record.file}, ${numberOf(next.slot)}`)
      if (wasPlaying) playUser(next)
      return
    }
    const { patch, name, junoEdit, dx7Edit } = next
    const own = { juno: junoEdit, dx7: dx7Edit }
    setSaid(`${name}, ${numberOf(patch.index)}`)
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
      octave={{ octave, setOctave }}
      monitor={monitor}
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
    const { patch, name, tags, junoEdit, dx7Edit } = shownFactory
    const { index, bank } = patch
    const juno = bank === 'juno106' ? (junoEdit ?? junoFactoryPatch(index)) : null
    const dx7 = bank === 'dx7' ? dx7FactoryVoice(index) : null
    const silent = silentPatch(patch, { juno: junoEdit })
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
    const renamed = name !== patch.name
    const facts = [
      tKey(t, PATCH_BANK_LABEL_KEYS[bank]),
      numberOf(index),
      // The editor's bar has no room for it.
      ...(inEditor || !renamed ? [] : [t('patches.onMd7', { name: patch.name })]),
      ...(junoEdit || dx7Edit || renamed ? [t('patches.edited')] : []),
      ...(silent ? [t('patches.silent.marker')] : []),
    ]
    if (inEditor) {
      return (
        <>
          {notices}
          <PatchEditor
            index={index}
            name={name}
            facts={facts}
            silent={why}
            art={art}
            save={save}
            reset={resetOf(index, { juno: junoEdit, dx7: dx7Edit, name: renamed ? name : null })}
            renamed={renamed}
            onRename={(next) => renamePatch(index, next)}
            onStep={step}
            onBack={closeSettings}
            keys={keysFor(name, sound)}
          >
            {juno ? (
              <JunoPanel
                key={index}
                index={index}
                name={name}
                edit={junoEdit}
                onChange={(next) => void changeJuno(index, next)}
              />
            ) : dx7 ? (
              <Dx7Editor
                key={index}
                original={dx7}
                name={name}
                edit={dx7Edit}
                onChange={(voice) => void changeDx7(index, voice)}
              />
            ) : null}
          </PatchEditor>
        </>
      )
    }
    return (
      <NowPlaying
        {...panelProps}
        name={name}
        facts={facts}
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
        favourite={shownFactory.favourite}
        onFavourite={() => void actions.toggleFavourite(index)}
        editLabel={t('patches.now.editSound')}
        onEdit={hasSettings(bank) ? () => openSettings(index) : null}
      />
    )
  }
  const saveNoteId = useId()
  const listStatus = save.statusOf()
  // The edits haven't been read yet, or the card is in use.
  const cardWaits =
    state.loading ||
    card.state.busy !== null ||
    card.state.status === 'opening' ||
    card.state.status === 'loading'
  // In the editor the bar says most of it.
  const { failure, savedTo } = save
  const saveNotices = (
    <>
      {failure && (!inEditor || save.statusOf(opened) === 'failed') && (
        <Toast tone="error" onDismiss={save.dismiss}>
          {t('card.errorAction.patches')} {errorMessage(t, failure.code)}
        </Toast>
      )}
      {(savedTo === 'folder' || (savedTo === 'usb' && !inEditor)) && (
        <Toast onDismiss={save.dismiss} autoDismiss>
          {t(savedTo === 'usb' ? 'patches.toCard.savedUsb' : 'patches.toCard.saved')}
        </Toast>
      )}
    </>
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
      {!inEditor && <h2 className="sr-only">{t('patches.title')}</h2>}
      <span id={previewNoteId} hidden>
        {previewNote}
      </span>
      <span role="status" className="sr-only">
        {said}
      </span>
      {nowPlaying()}
      <CardError card={card} />
      {saveNotices}
      {!inEditor && (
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
              {listStatus === 'oldFirmware' && (
                <InfoTip hover tone="warning" label={t('patches.save.whyOff')}>
                  {t('patches.save.status.oldFirmware')}
                </InfoTip>
              )}
              <span id={saveNoteId} hidden>
                {t(`patches.save.status.${listStatus}`)}
              </span>
              <PatchSaveButton
                status={listStatus}
                labels={{
                  shown:
                    listStatus === 'saving'
                      ? t('patches.save.saving')
                      : save.unsaved.length > 0
                        ? t('patches.save.all', { count: save.unsaved.length })
                        : t('patches.save.none'),
                  others: [t('patches.save.saving'), t('patches.save.none')],
                }}
                describedBy={saveNoteId}
                nameOf={state.nameOf}
                menu={[
                  {
                    label: t('patches.save.folder'),
                    onSelect: () => void save.save(undefined, { folder: true }),
                    ...(cardWaits
                      ? { disabled: true, description: t('errors.card.busy') }
                      : versions.length === 0 && {
                          disabled: true,
                          description: t('patches.save.none'),
                        }),
                  },
                  {
                    label: t('patches.save.match'),
                    onSelect: match.start,
                    ...(cardWaits && { disabled: true, description: t('errors.card.busy') }),
                  },
                ]}
                conflict={save.conflict}
                onSave={() => void save.save()}
                onKeep={() => save.keep(save.conflict?.indexes ?? [])}
                onReplace={() =>
                  void save.save(save.conflict?.indexes, {
                    replace: true,
                    folder: save.conflict?.folder ?? false,
                  })
                }
              />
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
                ref={list}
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
                {factoryRows.map(
                  ({ patch, name, favourite, tags, junoEdit, dx7Edit, discClicks }) => (
                    <FactoryPatchRow
                      key={patch.index}
                      index={patch.index}
                      name={name}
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
                      onOpen={hasSettings(patch.bank) ? openRow : undefined}
                      onFavourite={actions.toggleFavourite}
                    />
                  ),
                )}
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
                    onOpen={openSample}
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
      )}
      {match.dialogs}
    </div>
  )
}
