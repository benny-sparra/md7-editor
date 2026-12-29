/**
 * F2: the samples (docs/v1-spec.md §5), laid out as the Pads and Synth screens are: the chosen
 * sample over the list, with its actions and an editor in a dialog. The list holds
 * the active Set's slots and the whole Library, in crates; its Import button opens the Import
 * dialog, and files dropped anywhere on the screen land there too. Record opens the Record dialog,
 * and the take it saves opens here in the audio editor, to trim.
 */
import { Mic, Upload, X } from 'lucide-react'
import { useEffect, useId, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'

import type { CardController } from '@/hooks/use-card'
import type { SetController } from '@/hooks/use-set'
import type { SetsController } from '@/hooks/use-sets'
import type { PlaceResult } from '@/hooks/use-place-on-kit'
import { useAudition } from '@/hooks/use-audition'
import { useImport } from '@/hooks/use-import'
import { useSetSamples } from '@/hooks/use-set-samples'
import { useSlots } from '@/hooks/use-slots'
import { useSoundOrder } from '@/hooks/use-sound-features'
import { ownValue } from '@/lib/own-value'
import type { SlotNumber } from '@/lib/card/types'
import { useDevice } from '@/lib/device/device-provider'
import { toDeviceErrorCode, type DeviceErrorCode } from '@/lib/device/errors'
import { matchesEveryWord, searchWords } from '@/lib/text-search'
import { cn } from '@/lib/utils'
import { isOneShot } from '@/lib/workspace/facets'
import { queryAfterTagChange } from '@/lib/workspace/tags'
import type { LibrarySample, SampleQuery } from '@/lib/workspace/types'
import { CardError } from '@/components/card/card-gate'
import { formatBytes } from '@/components/format'
import { errorMessage, issueMessage, kitKeyName } from '@/components/messages'
import { PadTags } from '@/components/kit/pad-tags'
import {
  LibrarySampleArt,
  NowPlaying,
  SampleArt,
  SampleLine,
  SAMPLE_EDITOR_SIZE,
} from '@/components/patches/now-playing'
import type { FilledSlotRow } from '@/components/patches/user-patch-row'
import { UndoButtons, useSetUndo, useUndoKeys } from '@/components/sets/set-undo'
import { ScreenLoading } from '@/components/shell/screen-loading'
import { ConfirmDialog } from '@/components/ui/confirm-dialog'
import { Button, inputClass, Panel } from '@/components/ui/controls'
import { InfoTip } from '@/components/ui/info-tip'
import { ModeSignpost } from '@/components/ui/mode-signpost'
import { Rocker } from '@/components/ui/rocker'
import { RowMenu, type RowMenuItem } from '@/components/ui/row-menu'
import { Toast, useDismissable } from '@/components/ui/toast'
import { AddToSlot } from './add-to-slot'
import { AuditionButton } from './audition-button'
import { useImporter } from './import-dialog'
import { LibraryBulk } from './library-bulk'
import { LibraryAudio, LibrarySampleEditor } from './library-sample-editor'
import { LoopSlicer } from './loop-slicer'
import type { RecordedTake } from './record-dialog'
import { FacetChips, RoleFilter, SampleRolePicker } from './role-filters'
import { BpmFilter, KeyFilter, MusicFields, musicFacts } from './music-fields'
import { SampleList, itemFormat, withoutWav, type SampleItem } from './sample-list'
import { TagChips } from './tag-chips'
import { TagManager } from './tag-manager'
import { TagsPopover } from './tags-popover'
import { TrimEditor } from './trim-editor'
import type { AuditionController } from './types'

/**
 * The list's crates: the active Set's slots, the whole Library, Library samples no Set uses, and
 * the samples the Import dialog has brought in.
 */
const CRATES = ['set', 'library', 'loose', 'imported'] as const
type Crate = (typeof CRATES)[number]

interface SamplesScreenProps {
  card: CardController
  sets: SetsController
  set: SetController
}

export function SamplesScreen(props: SamplesScreenProps) {
  // The Library works without a Set; the slots wait for the active one. Only the first load hides
  // the screen: a Set read again later, as after an import from the card, leaves the screen up,
  // with its crate, its chosen sample and the import queue.
  const [shown, setShown] = useState(props.set.state.status !== 'loading')
  if (!shown && props.set.state.status !== 'loading') setShown(true)
  if (!shown) return <ScreenLoading />
  return <Samples {...props} />
}

function Samples({ card, sets, set }: SamplesScreenProps) {
  const slots = useSlots(set)
  const importer = useImporter()
  if (!importer) throw new Error('The Samples screen needs the Import dialog around it')
  const audition = useAudition()

  // How many Sets use each Library sample, counting the active Set's edits not saved yet.
  const usedIn = useMemo(() => {
    if (sets.state.status !== 'ready') return undefined
    const counts = new Map<string, number>()
    for (const item of sets.state.sets) {
      const files = item.id === set.state.id ? set.state.files : item.files
      for (const id of new Set(Object.values(files))) counts.set(id, (counts.get(id) ?? 0) + 1)
    }
    return counts
  }, [sets.state.status, sets.state.sets, set.state.id, set.state.files])

  return (
    <SamplesView
      card={card}
      set={set}
      usedIn={usedIn}
      slots={slots}
      imports={importer.imports}
      audition={audition}
      onImport={importer.open}
      added={importer.added}
      onRecord={importer.record}
      recorded={importer.recorded}
      onRecordedOpened={importer.onRecordedOpened}
    />
  )
}

interface SamplesViewProps {
  /** The card, to say when it can't be read; null where there's none to mind. */
  card: CardController | null
  set: SetController
  /**
   * How many Sets use each sample, by id; a sample not listed is used by none. Without it there's
   * no Not in a set crate and no "Remove unused samples".
   */
  usedIn: ReadonlyMap<string, number> | undefined
  slots: ReturnType<typeof useSlots>
  imports: ReturnType<typeof useImport>
  audition: AuditionController
  /** Opens the Import dialog. */
  onImport: () => void
  /** Goes up each time files go into the import queue, which then shows in Just imported. */
  added: number
  /** Opens the Record dialog. */
  onRecord: () => void
  /** A take just recorded, to open in the audio editor. */
  recorded: RecordedTake | null
  /** Called once it's open. */
  onRecordedOpened: () => void
}

/** The screen, given what it shows, so it can be tried with any. */
export function SamplesView({
  card,
  set,
  usedIn,
  slots,
  imports,
  audition,
  onImport,
  added,
  onRecord,
  recorded,
  onRecordedOpened,
}: SamplesViewProps) {
  const { t, i18n } = useTranslation()
  const device = useDevice()
  const ready = set.state.status === 'ready'
  const [slotError, dismissSlotError] = useDismissable(slots.state.error)
  const { state: library, actions: importActions } = imports
  // Counts tag changes made anywhere but the chosen sample's own Tag button, so its tags are read
  // again. Its own changes leave them be, so its open picker stays open.
  const [tagged, setTagged] = useState(0)
  const libraryActions = {
    ...importActions,
    tagSamples: async (ids: readonly string[], text: string, on: boolean) => {
      const changed = await importActions.tagSamples(ids, text, on)
      setTagged((count) => count + 1)
      return changed
    },
  }
  const [listError, dismissListError] = useDismissable(library.error)
  const setSamples = useSetSamples(set)
  const [auditionError, dismissAuditionError] = useDismissable(audition.state.error)
  const store = set.state.source

  const [crateChoice, setCrateChoice] = useState<Crate | null>(null)
  const [chosenId, setChosenId] = useState<string | null>(null)
  // Ticked Library samples, kept while a search hides them; only the ones shown count.
  const [ticked, setTicked] = useState<ReadonlySet<string>>(new Set())
  // More like this (docs/plan/tagging.md §5.1): the sample the Library is ordered by sound against.
  const [like, setLike] = useState<LibrarySample | null>(null)
  const soundOrder = useSoundOrder(like, library.samples)
  const facets = library.query.facets ?? []
  // The kind, tempo and key filters stay folded away until asked for, unless one is already on.
  const filtersOn = facets.length + (library.query.bpm ? 1 : 0) + (library.query.key ? 1 : 0)
  const [showFacets, setShowFacets] = useState(filtersOn > 0)

  const [editorOpen, setEditorOpen] = useState(false)
  // The slot the editor is open on, if it's a slot's: saving an edit puts another sample in it.
  const [editedSlot, setEditedSlot] = useState<number | null>(null)
  // The open editor's close, which asks first about an unsaved edit.
  const closeEditor = useRef<() => void>(null)
  const editButton = useRef<HTMLButtonElement>(null)

  const [managing, setManaging] = useState(false)
  const [removing, setRemoving] = useState<LibrarySample | null>(null)
  const [clearing, setClearing] = useState<FilledSlotRow | null>(null)
  const [slicing, setSlicing] = useState<LibrarySample | null>(null)
  const [editingSample, setEditingSample] = useState<LibrarySample | null>(null)
  // Why the take now in the editor stopped by itself, if it did.
  const [takeEnded, setTakeEnded] = useState<'limit' | 'disconnected' | null>(null)
  // The name the last audio edit was saved as, and what the last slice put on the pads.
  const [edited, setEdited] = useState<string | null>(null)
  const [made, setMade] = useState<{ name: string; count: number; result: PlaceResult } | null>(
    null,
  )
  const [bulkError, setBulkError] = useState<DeviceErrorCode | null>(null)
  // The unused samples the confirm dialog asks about, and how many the last run removed.
  const [unused, setUnused] = useState<LibrarySample[] | null>(null)
  const [removedUnused, setRemovedUnused] = useState<number | null>(null)
  // How many samples the last Give samples their suggested roles changed.
  const [accepted, setAccepted] = useState<number | null>(null)

  const titleId = useId()
  const cratesId = useId()
  const radioName = useId()

  // The slots in use, each with the Library sample its file is, if it is one.
  const listed = soundOrder?.status === 'ready' ? soundOrder.samples : library.samples
  const listedById = new Map(listed.map((sample) => [sample.id, sample]))
  const usedRows = ready
    ? slots.state.rows.filter((row): row is FilledSlotRow => Boolean(row.record))
    : []
  const sampleIdOf = (row: FilledSlotRow) =>
    ownValue(set.state.files, row.record.file.toLowerCase())
  const rowOf = new Map<string, FilledSlotRow>()
  for (const row of usedRows) {
    const id = sampleIdOf(row)
    if (id !== undefined && !rowOf.has(id)) rowOf.set(id, row)
  }
  const everySlot: SampleItem[] = usedRows.map((row) => {
    const id = sampleIdOf(row)
    // The Set's own copy is there from the start, so the stage doesn't grow as the others are read.
    const sample =
      id === undefined
        ? undefined
        : (listedById.get(id) ??
          setSamples.samples.get(id) ??
          set.state.samples.get(id) ??
          undefined)
    return { id: sample?.id ?? `slot:${row.slot}`, name: row.displayName ?? '', sample, row }
  })
  // The Library's query narrows the slots too: the words by slot, name and file, and the other
  // filters to the slots whose sample they leave in.
  const { query } = library
  const words = searchWords(query.text ?? '')
  const narrowed = Boolean(
    query.tags?.length ||
    query.notTags?.length ||
    query.role ||
    query.facets?.length ||
    query.bpm ||
    query.key,
  )
  const slotItems = everySlot.filter(
    ({ row, sample }) =>
      matchesEveryWord(words, [String(row!.slot), row!.displayName, row!.record.file]) &&
      (!narrowed || (sample !== undefined && listedById.has(sample.id))),
  )
  const libraryItems: SampleItem[] = listed.map((sample) => ({
    id: sample.id,
    name: sample.name,
    sample,
    row: rowOf.get(sample.id),
  }))
  const importedIds = new Set(
    library.items.flatMap((item) =>
      (item.status === 'done' || item.status === 'duplicate') && item.sample
        ? [item.sample.id]
        : [],
    ),
  )
  const crates: Record<Crate, SampleItem[]> = {
    set: slotItems,
    library: libraryItems,
    loose: usedIn ? libraryItems.filter(({ id }) => !usedIn.get(id)) : [],
    imported: libraryItems.filter(({ id }) => importedIds.has(id)),
  }
  const offered = CRATES.filter(
    (name) =>
      name === 'library' ||
      (name === 'set' && ready) ||
      (name === 'loose' && usedIn) ||
      (name === 'imported' && importedIds.size > 0),
  )
  const crate: Crate =
    crateChoice && offered.includes(crateChoice)
      ? crateChoice
      : ready && usedRows.length > 0
        ? 'set'
        : 'library'
  const shown = crates[crate]
  const tickedShown = shown.flatMap(({ sample }) =>
    sample && ticked.has(sample.id) ? [sample] : [],
  )
  const tickable = shown.flatMap(({ sample }) => sample ?? [])

  // The newest import still in the queue, so a sample just imported is ready to place.
  const newestImport = library.items.findLast((item) => item.status === 'done')?.sample?.id
  // The chosen sample stays chosen while a filter hides it, so its open editor keeps its edit.
  const chosen =
    (editorOpen ? everySlot.find(({ row }) => row?.slot === editedSlot) : undefined) ??
    shown.find(({ id }) => id === chosenId) ??
    everySlot.find(({ id }) => id === chosenId) ??
    libraryItems.find(({ id }) => id === chosenId) ??
    shown.find(({ id }) => id === newestImport) ??
    shown[0]
  const chosenRow = chosen?.row
  const chosenSample = chosen?.sample
  const chosenName = chosen ? withoutWav(chosen.name) : ''
  // What the Tags… beside "No tags yet" tags: the ticked samples, else the chosen one.
  const firstTargets = tickedShown.length > 0 ? tickedShown : chosenSample ? [chosenSample] : []
  const editing = editorOpen && chosen !== undefined

  const undo = useSetUndo(set, {
    editing: editing ? (chosenRow?.slot ?? null) : undefined,
    onDone: () => {
      setMade(null)
      setEdited(null)
    },
  })
  useUndoKeys(undo, !editing)

  /** Closes the editor. An unsaved edit has been let go by now. */
  const shutEditor = () => {
    audition.actions.stop()
    if (chosen) setChosenId(chosen.id)
    setEditorOpen(false)
    editButton.current?.focus()
  }
  const choose = (id: string) => setChosenId(id)
  /** After a Library sample's edit is saved as a new sample, which is then the one chosen. */
  const onSampleSaved = (sample: LibrarySample) => {
    setEdited(sample.name)
    void libraryActions.refresh().then(() => setChosenId(sample.id))
  }

  const play = (item: SampleItem) => {
    if (item.row && store) void audition.actions.playSlot(store, item.row.record)
    else if (item.sample) void audition.actions.playSample(item.sample.id)
  }
  const playKey = (item: SampleItem) =>
    item.row ? `slot:${item.row.slot}` : `sample:${item.sample?.id}`

  const tick = (ids: readonly string[], on: boolean) =>
    setTicked((current) => {
      const next = new Set(current)
      for (const id of ids) {
        if (on) next.add(id)
        else next.delete(id)
      }
      return next
    })

  const setFilter = <K extends 'role' | 'facets' | 'bpm' | 'key'>(
    key: K,
    value: SampleQuery[K],
  ) => {
    const { [key]: _old, ...rest } = query
    const unset = value === undefined || (Array.isArray(value) && value.length === 0)
    libraryActions.setQuery(unset ? rest : { ...rest, [key]: value })
  }
  const required = query.tags ?? []
  const excluded = query.notTags ?? []
  const setTagFilter = (tags: string[], notTags: string[]) => {
    const { tags: _tags, notTags: _notTags, ...rest } = query
    libraryActions.setQuery({
      ...rest,
      ...(tags.length > 0 ? { tags } : {}),
      ...(notTags.length > 0 ? { notTags } : {}),
    })
  }

  /** After a tag changes, so the Library and the Set's samples catch up. */
  const refreshTags = () => {
    void libraryActions.refresh()
    setSamples.reload()
  }
  /** After a tag changes somewhere other than the chosen sample's Tag button. */
  const onTagged = () => {
    refreshTags()
    setTagged((count) => count + 1)
  }

  const free = ready ? slots.state.rows.filter((row) => !row.record).map((row) => row.slot) : []

  // Once files go into the import queue, show them as they arrive, with nothing filtered out.
  const { setQuery } = importActions
  const seenAdded = useRef(added)
  useEffect(() => {
    if (added === seenAdded.current) return
    seenAdded.current = added
    setCrateChoice('imported')
    // The newest import takes the stage, unless an editor is out on something else.
    if (!editing) setChosenId(null)
    setLike(null)
    setQuery({})
  }, [added, editing, setQuery])

  // A take just saved opens in the editor, to trim, and is the one chosen behind it.
  useEffect(() => {
    if (!recorded) return
    const { sample, ended } = recorded
    onRecordedOpened()
    setEdited(null)
    setEditorOpen(false)
    setTakeEnded(ended === 'stopped' ? null : ended)
    setEditingSample(sample)
    void importActions.refresh().then(() => setChosenId(sample.id))
  }, [recorded, onRecordedOpened, importActions])

  /** Asks before removing every sample in the library, shown or not, that no Set uses. */
  const askRemoveUnused = async () => {
    // Cleared first, so asking again brings a fresh toast rather than leaving the old one.
    setUnused(null)
    setRemovedUnused(null)
    setBulkError(null)
    try {
      const all = await device.library.list()
      setUnused(all.filter((sample) => !usedIn?.get(sample.id)))
    } catch (failure) {
      setBulkError(toDeviceErrorCode(failure))
    }
  }

  const removeUnused = async (samples: readonly LibrarySample[]) => {
    let removed = 0
    for (const sample of samples) {
      if (audition.state.playing === `sample:${sample.id}`) audition.actions.stop()
      if (await libraryActions.removeSample(sample.id)) removed++
    }
    setRemovedUnused(removed)
  }

  const acceptSuggested = async () => {
    setAccepted(null)
    setAccepted(await libraryActions.acceptSuggestedRoles())
  }

  // The chosen sample's menu: what's left once the strip has its everyday actions.
  const menuItems: RowMenuItem[] = chosenSample
    ? [
        isOneShot(chosenSample)
          ? {
              label: t('soundMatch.moreLikeThis'),
              onSelect: () => {
                setChosenId(chosenSample.id)
                setCrateChoice('library')
                setLike(chosenSample)
              },
            }
          : {
              label: t('soundMatch.moreLikeThis'),
              disabled: true,
              description: t('soundMatch.onlyOneShots'),
              onSelect: () => {},
            },
        ready
          ? {
              label: t('library.slice'),
              onSelect: () => {
                setMade(null)
                setSlicing(chosenSample)
              },
            }
          : {
              label: t('library.slice'),
              disabled: true,
              description: t('library.sliceNeedsSet'),
              onSelect: () => {},
            },
        ...(chosenRow
          ? [
              {
                label: t('samples.editLibraryCopy'),
                onSelect: () => {
                  setEdited(null)
                  setEditingSample(chosenSample)
                },
              },
            ]
          : []),
        { label: t('library.removeItem'), danger: true, onSelect: () => setRemoving(chosenSample) },
      ]
    : []

  const facts = chosen
    ? [
        ...(chosenRow ? [t('kit.now.slot', { slot: chosenRow.slot })] : []),
        ...(chosenRow?.kitKeys.length
          ? [t('kit.onKeys', { keys: chosenRow.kitKeys.map(kitKeyName).join(' ') })]
          : []),
        ...musicFacts(t, chosenSample, i18n.language),
        ...itemFormat(t, chosen, i18n.language),
      ]
    : []
  const problem = chosenRow?.issues.find((issue) => issue.severity === 'error')

  const emptyText =
    crate === 'library' && library.total === 0
      ? t('samples.empty')
      : crate === 'set' && everySlot.length === 0
        ? t('samples.noneInSet')
        : crate === 'loose' && libraryItems.length > 0 && !(narrowed || words.length)
          ? t('library.removeUnusedNone')
          : crate === 'imported'
            ? t('samples.importing')
            : t('library.noMatch')

  const notices = (
    <>
      {undo.notice}
      {/* The open editor says it itself. */}
      {auditionError && !(editorOpen && chosenRow) && (
        <Toast tone="error" onDismiss={dismissAuditionError}>
          {errorMessage(t, auditionError)}
        </Toast>
      )}
      {slotError && (
        <Toast tone="error" onDismiss={dismissSlotError}>
          {slotError.slot !== null && `${t('slots.errorFor', { slot: slotError.slot })} `}
          {errorMessage(t, slotError.code)}
        </Toast>
      )}
      {listError && (
        <Toast tone="error" onDismiss={dismissListError}>
          {errorMessage(t, listError)}
        </Toast>
      )}
      {bulkError && (
        <Toast tone="error" onDismiss={() => setBulkError(null)}>
          {errorMessage(t, bulkError)}
        </Toast>
      )}
      {accepted !== null && (
        <Toast onDismiss={() => setAccepted(null)} autoDismiss>
          {t('library.acceptedSuggested', { count: accepted })}
        </Toast>
      )}
      {removedUnused !== null && (
        <Toast onDismiss={() => setRemovedUnused(null)} autoDismiss>
          {t('library.removedUnused', { count: removedUnused })}
        </Toast>
      )}
      {unused?.length === 0 && (
        <Toast onDismiss={() => setUnused(null)} autoDismiss>
          {t('library.removeUnusedNone')}
        </Toast>
      )}
      {edited && (
        <Toast onDismiss={() => setEdited(null)} autoDismiss>
          {t('library.edited', { name: edited })}
        </Toast>
      )}
      {made && (
        <Toast onDismiss={() => setMade(null)} autoDismiss={made.result.complete}>
          {made.result.complete
            ? t('library.made', {
                count: made.count,
                name: made.name,
                first: kitKeyName(made.result.placed[0]?.key ?? 0),
                last: kitKeyName(made.result.placed.at(-1)?.key ?? 0),
              })
            : t('library.madeIncomplete', { placed: made.result.placed.length, count: made.count })}
        </Toast>
      )}
    </>
  )

  return (
    <div className="flex flex-1 flex-col gap-4">
      <h2 className="sr-only">{t('slots.title')}</h2>
      {card && <CardError card={card} />}
      <NowPlaying
        name={chosen ? chosenName : t('samples.now.none')}
        facts={facts}
        art={
          chosenRow ? (
            <SampleArt set={set} row={chosenRow} audition={audition} />
          ) : chosenSample ? (
            <LibrarySampleArt sample={chosenSample} audition={audition} />
          ) : (
            <SampleLine />
          )
        }
        tags={
          chosenSample && (
            <PadTags
              key={`${chosenSample.id} ${tagged}`}
              sampleId={chosenSample.id}
              name={chosenName}
              onTagged={refreshTags}
            />
          )
        }
        silent={problem ? issueMessage(t, problem) : null}
        favourite={chosenRow?.favourite ?? false}
        onFavourite={chosenRow ? () => void slots.actions.toggleFavourite(chosenRow.slot) : null}
        onStep={(by) => {
          if (shown.length === 0) return
          const at = shown.findIndex(({ id }) => id === chosen?.id)
          const next = at < 0 ? shown[0]! : shown[(at + by + shown.length) % shown.length]!
          choose(next.id)
        }}
        stepLabels={{ previous: t('samples.now.previous'), next: t('samples.now.next') }}
        controls={
          chosen && (
            <div className="flex flex-wrap items-center gap-x-3 gap-y-2 border-t border-border px-4 py-2">
              <AuditionButton
                playing={audition.state.playing === playKey(chosen)}
                label={t('library.audition', { name: chosenName })}
                onPlay={() => play(chosen)}
                onStop={audition.actions.stop}
              />
              <InfoTip hover label={t('samples.details', { name: chosenName })}>
                <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1">
                  {chosenRow && (
                    <>
                      <dt className="text-muted-foreground">{t('samples.file')}</dt>
                      <dd className="break-all">{chosenRow.record.file}</dd>
                    </>
                  )}
                  {chosenSample && (
                    <>
                      <dt className="text-muted-foreground">{t('library.size')}</dt>
                      <dd>{formatBytes(t, chosenSample.md7.bytes, i18n.language)}</dd>
                      <dt className="text-muted-foreground">{t('music.kind')}</dt>
                      <dd>{isOneShot(chosenSample) ? t('music.oneShot') : t('music.loop')}</dd>
                      <dt className="text-muted-foreground">{t('library.original')}</dt>
                      <dd className="break-all">{chosenSample.source.fileName}</dd>
                      {chosenSample.derivedFrom && (
                        <>
                          <dt className="text-muted-foreground">{t('library.madeFrom')}</dt>
                          <dd>{chosenSample.derivedFrom.name}</dd>
                        </>
                      )}
                      {usedIn && (
                        <>
                          <dt className="text-muted-foreground">{t('library.usedInLabel')}</dt>
                          <dd>
                            {t('library.usedIn', { count: usedIn.get(chosenSample.id) ?? 0 })}
                          </dd>
                        </>
                      )}
                    </>
                  )}
                  {!chosenSample && (
                    <>
                      <dt className="text-muted-foreground">{t('library.tags')}</dt>
                      <dd>{t('tagPicker.notInLibrary')}</dd>
                    </>
                  )}
                </dl>
              </InfoTip>
              {chosenSample && (
                <SampleRolePicker
                  sample={chosenSample}
                  onChange={(role) => void libraryActions.setRole([chosenSample.id], role)}
                />
              )}
              {chosenSample && (
                <MusicFields
                  key={chosenSample.id}
                  sample={chosenSample}
                  onChange={(change) => libraryActions.setMusic(chosenSample.id, change)}
                />
              )}
              <div className="ml-auto flex flex-wrap items-center gap-2">
                {chosenRow ? (
                  <Button onClick={() => setClearing(chosenRow)}>
                    {t('samples.removeFromSet')}
                  </Button>
                ) : chosenSample && !ready ? (
                  <p className="text-sm text-muted-foreground">{t('library.noCard')}</p>
                ) : (
                  chosenSample && (
                    <AddToSlot
                      key={chosenSample.id}
                      sampleId={chosenSample.id}
                      name={chosenSample.name}
                      free={free}
                      slotActions={slots.actions}
                    />
                  )
                )}
                {chosenSample && (
                  <RowMenu
                    label={t('library.sampleMenu', { name: chosenName })}
                    items={menuItems}
                  />
                )}
              </div>
            </div>
          )
        }
        editLabel={
          chosenRow
            ? t('kit.now.edit', { name: chosenName })
            : t('samples.now.editAudio', { name: chosenName })
        }
        noEditLabel={t('samples.now.nothing')}
        editRef={editButton}
        editing={editing}
        onEdit={
          chosen
            ? () => {
                setEdited(null)
                // Settled on, so an import finishing doesn't change it under the editor.
                setChosenId(chosen.id)
                setEditedSlot(chosenRow?.slot ?? null)
                setEditorOpen(true)
              }
            : null
        }
        onDismiss={() => (closeEditor.current ?? shutEditor)()}
        onClose={shutEditor}
        notices={notices}
        editor={{ className: SAMPLE_EDITOR_SIZE }}
      >
        {chosenRow ? (
          <TrimEditor
            key={chosenRow.slot}
            set={set}
            record={chosenRow.record}
            wav={chosenRow.wav}
            rows={slots.state.rows}
            actions={slots.actions}
            undo={undo}
            audition={audition}
            onTagged={onTagged}
            onClose={shutEditor}
            closeRef={closeEditor}
          />
        ) : (
          chosenSample && (
            <LibraryAudio
              key={chosenSample.id}
              sample={chosenSample}
              audition={audition}
              onClose={shutEditor}
              onSaved={(sample) => {
                shutEditor()
                onSampleSaved(sample)
              }}
              closeRef={closeEditor}
            />
          )
        )}
      </NowPlaying>

      <Panel
        title={t('samples.title')}
        labelledBy={titleId}
        stickyHeader
        actions={
          <>
            <UndoButtons undo={undo} />
            <Button
              icon={<Upload size={14} aria-hidden />}
              aria-haspopup="dialog"
              onClick={onImport}
            >
              {t('samples.import')}
            </Button>
            <Button
              icon={<Mic size={14} aria-hidden />}
              aria-haspopup="dialog"
              onClick={() => {
                audition.actions.stop()
                onRecord()
              }}
            >
              {t('samples.record')}
            </Button>
            <input
              type="search"
              aria-label={t('samples.search')}
              placeholder={t('samples.search')}
              className={cn(inputClass, 'w-56')}
              value={query.text ?? ''}
              onChange={(event) => libraryActions.setQuery({ ...query, text: event.target.value })}
            />
          </>
        }
      >
        <div className="flex flex-col gap-2">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
            <div className="flex items-center gap-1">
              <Rocker
                label={t('samples.crates')}
                idBase={cratesId}
                value={crate}
                onChange={(next) => {
                  // What's chosen stays chosen, so the stage doesn't change under the list.
                  setChosenId(chosen?.id ?? null)
                  setCrateChoice(next)
                }}
                items={offered.map((name) => ({
                  id: name,
                  label: (
                    <>
                      {t(`samples.crate.${name}`)}
                      <span className="ml-1.5 inline-block font-mono font-normal tracking-normal opacity-85">
                        {crates[name].length}
                      </span>
                    </>
                  ),
                }))}
              />
              {ready && <ModeSignpost data="slots" />}
            </div>
            <div className="ml-auto flex flex-wrap items-center gap-2">
              <RoleFilter
                value={query.role}
                counts={library.roles}
                onChange={(role) => setFilter('role', role)}
              />
              <Button
                aria-expanded={showFacets}
                aria-controls={`${cratesId}-facets`}
                onClick={() => setShowFacets(!showFacets)}
              >
                {filtersOn > 0
                  ? t('library.filtersOn', { count: filtersOn })
                  : t('library.filters')}
              </Button>
              <RowMenu
                label={t('library.listMenu')}
                items={[
                  ...(library.tags.length > 0
                    ? [{ label: t('library.manageTags'), onSelect: () => setManaging(true) }]
                    : []),
                  { label: t('library.acceptSuggested'), onSelect: () => void acceptSuggested() },
                  ...(usedIn
                    ? [{ label: t('library.removeUnused'), onSelect: () => void askRemoveUnused() }]
                    : []),
                ]}
              />
            </div>
          </div>
          {library.tags.length === 0 && libraryItems.length > 0 && (
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
              <span>{t('library.noTagsYet')}</span>
              {firstTargets.length > 0 && (
                <TagsPopover
                  targets={firstTargets}
                  tags={library.tags}
                  onTag={(tag, on) =>
                    libraryActions.tagSamples(
                      firstTargets.map(({ id }) => id),
                      tag,
                      on,
                    )
                  }
                  label={
                    tickedShown.length > 0
                      ? t('library.bulk.tagsTitle', { count: tickedShown.length })
                      : t('tagPicker.title', { name: chosenSample?.name ?? '' })
                  }
                />
              )}
            </div>
          )}
          <TagChips
            tags={library.tags}
            facets={library.facets}
            required={required}
            excluded={excluded}
            onChange={setTagFilter}
          />
          <div id={`${cratesId}-facets`} hidden={!showFacets}>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
              <div className="flex items-center gap-1">
                <FacetChips
                  value={facets}
                  counts={library.facetCounts}
                  onChange={(next) => setFilter('facets', next)}
                />
                <InfoTip label={t('library.facets.about')}>
                  {t('library.facets.oneShotRule')}
                </InfoTip>
              </div>
              <BpmFilter value={query.bpm} onChange={(bpm) => setFilter('bpm', bpm)} />
              <KeyFilter
                value={query.key}
                keys={library.keys}
                onChange={(key) => setFilter('key', key)}
              />
            </div>
          </div>
          {required.length + excluded.length > 0 && (
            <Button
              variant="quiet"
              className="self-start px-1.5"
              icon={<X size={14} aria-hidden />}
              onClick={() => setTagFilter([], [])}
            >
              {t('library.clearTags')}
            </Button>
          )}
        </div>
        <div
          role="tabpanel"
          id={`${cratesId}-${crate}-panel`}
          aria-labelledby={`${cratesId}-${crate}`}
          className="mt-3 flex min-w-0 flex-col gap-2"
        >
          {like && crate !== 'set' && (
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
              <span role="status" className="min-w-0 flex-1 text-muted-foreground">
                {soundOrder?.status === 'ready'
                  ? t('soundMatch.ordered', { name: like.name, count: shown.length })
                  : t('soundMatch.measuring')}
              </span>
              <Button
                variant="quiet"
                className="px-1.5"
                icon={<X size={14} aria-hidden />}
                onClick={() => setLike(null)}
              >
                {t('soundMatch.nameOrder')}
              </Button>
            </div>
          )}
          <LibraryBulk
            targets={tickedShown}
            shown={shown.length}
            tags={library.tags}
            actions={libraryActions}
            free={ready ? free : null}
            slotActions={slots.actions}
            audition={audition}
            {...(usedIn ? { usedIn } : {})}
            onUntick={(ids) => tick(ids, false)}
            leading={
              tickable.length > 0 && (
                <input
                  type="checkbox"
                  aria-label={t('library.tickAll')}
                  className="size-4 shrink-0 accent-accent"
                  ref={(element) => {
                    if (element)
                      element.indeterminate =
                        tickedShown.length > 0 && tickedShown.length < tickable.length
                  }}
                  checked={tickedShown.length === tickable.length}
                  onChange={(event) =>
                    tick(
                      tickable.map(({ id }) => id),
                      event.target.checked,
                    )
                  }
                />
              )
            }
          />
          {shown.length === 0 ? (
            <div className="flex flex-col items-start gap-3 py-6">
              <p className="text-sm text-muted-foreground">{emptyText}</p>
              {crate === 'library' && library.total === 0 && (
                <Button
                  icon={<Upload size={14} aria-hidden />}
                  aria-haspopup="dialog"
                  onClick={onImport}
                >
                  {t('library.goToImport')}
                </Button>
              )}
            </div>
          ) : (
            <SampleList
              key={crate}
              items={shown}
              chosenId={chosen?.id}
              onChoose={choose}
              ticked={ticked}
              onTick={tick}
              audition={audition}
              onPlay={play}
              onFavourite={(slot: SlotNumber) => void slots.actions.toggleFavourite(slot)}
              tags={library.tags}
              onTag={(sampleId, tag, on) => libraryActions.tagSamples([sampleId], tag, on)}
              usedIn={usedIn}
              name={radioName}
            />
          )}
        </div>
      </Panel>

      {slicing && ready && (
        <LoopSlicer
          key={slicing.id}
          sample={slicing}
          set={set}
          slotActions={slots.actions}
          audition={audition}
          onClose={() => setSlicing(null)}
          onMade={(result) => {
            setMade({ name: slicing.name, count: result.placed.length, result })
            setSlicing(null)
            void libraryActions.refresh()
          }}
        />
      )}
      {managing && (
        <TagManager
          tags={library.tags}
          onClose={() => setManaging(false)}
          onChanged={async (change, complete) => {
            // A new query lists again by itself; otherwise list again to show what did change.
            if (complete) {
              libraryActions.setQuery(
                queryAfterTagChange(query, change.tag, change.kind === 'delete' ? null : change.to),
              )
            } else {
              await libraryActions.refresh()
            }
            setSamples.reload()
            setTagged((count) => count + 1)
          }}
        />
      )}
      {editingSample && (
        <LibrarySampleEditor
          key={editingSample.id}
          sample={editingSample}
          audition={audition}
          notice={
            takeEnded && (
              <Toast tone="warning" onDismiss={() => setTakeEnded(null)}>
                {t(`record.ended.${takeEnded}`, { name: editingSample.name })}
              </Toast>
            )
          }
          onClose={() => {
            setEditingSample(null)
            setTakeEnded(null)
          }}
          onSaved={(sample) => {
            setEditingSample(null)
            setTakeEnded(null)
            onSampleSaved(sample)
          }}
        />
      )}
      <ConfirmDialog
        open={removing !== null}
        title={t('library.removeTitle', { name: removing?.name ?? '' })}
        confirmLabel={t('library.removeShort')}
        closeLabel={t('common.close')}
        onCancel={() => setRemoving(null)}
        onConfirm={() => {
          if (!removing) return
          if (audition.state.playing === `sample:${removing.id}`) audition.actions.stop()
          void libraryActions.removeSample(removing.id)
          setRemoving(null)
        }}
      >
        {t('library.removeBody', { name: removing?.name ?? '' })}
      </ConfirmDialog>
      <ConfirmDialog
        open={clearing !== null}
        title={t('slots.clearTitle', { slot: clearing?.slot })}
        confirmLabel={t('slots.action.clear')}
        closeLabel={t('common.close')}
        onCancel={() => setClearing(null)}
        onConfirm={() => {
          if (!clearing) return
          const { slot } = clearing
          setClearing(null)
          slots.actions.clear(slot)
        }}
      >
        {t('slots.clearBody', { name: clearing?.displayName ?? '' })}
      </ConfirmDialog>
      <ConfirmDialog
        open={Boolean(unused?.length)}
        title={t('library.removeUnusedTitle')}
        confirmLabel={t('library.removeUnusedConfirm')}
        closeLabel={t('common.close')}
        onCancel={() => setUnused(null)}
        onConfirm={() => {
          const samples = unused ?? []
          setUnused(null)
          void removeUnused(samples)
        }}
      >
        {t('library.removeUnusedBody', {
          count: unused?.length ?? 0,
          names: new Intl.ListFormat(i18n.language, { type: 'conjunction' }).format(
            (unused ?? []).map((sample) => sample.name),
          ),
        })}
      </ConfirmDialog>
    </div>
  )
}
