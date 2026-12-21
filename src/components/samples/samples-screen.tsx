/**
 * F2: the samples (docs/v1-spec.md §5), laid out as the Pads and Synth screens are: the chosen
 * sample over the list, with its actions and the editor that slides out under it. The list holds
 * the active Set's slots and the whole Library, in crates; its Import button slides out the import
 * drawer, and files dropped anywhere on the screen land there too.
 */
import { Upload, X } from 'lucide-react'
import { useId, useMemo, useRef, useState } from 'react'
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
import { useTurntableTracks } from '@/hooks/use-turntable-tracks'
import { useWorkspace } from '@/hooks/use-workspace'
import { fillEmptyKeys } from '@/lib/card/model'
import { KIT_EMPTY, type SlotNumber } from '@/lib/card/types'
import { useDevice } from '@/lib/device/device-provider'
import { toDeviceErrorCode, type DeviceErrorCode } from '@/lib/device/errors'
import { matchesEveryWord, searchWords } from '@/lib/text-search'
import { cn } from '@/lib/utils'
import { isOneShot } from '@/lib/workspace/facets'
import { queryAfterTagChange } from '@/lib/workspace/tags'
import type { LibrarySample, SampleQuery } from '@/lib/workspace/types'
import type { BundleSource } from '@/lib/workspace/sample-bundle'
import { CardError } from '@/components/card/card-gate'
import { formatBytes } from '@/components/format'
import { errorMessage, issueMessage, kitKeyName } from '@/components/messages'
import { PadTags } from '@/components/kit/pad-tags'
import {
  LibrarySampleArt,
  NowPlaying,
  SampleArt,
  SampleLine,
} from '@/components/patches/now-playing'
import type { FilledSlotRow } from '@/components/patches/user-patch-row'
import { navigate } from '@/components/shell/route'
import { ScreenLoading } from '@/components/shell/screen-loading'
import { ConfirmDialog } from '@/components/ui/confirm-dialog'
import { Button, inputClass, Panel } from '@/components/ui/controls'
import { Drawer } from '@/components/ui/drawer'
import { InfoTip } from '@/components/ui/info-tip'
import { ModeSignpost } from '@/components/ui/mode-signpost'
import { Rocker } from '@/components/ui/rocker'
import { RowMenu, type RowMenuItem } from '@/components/ui/row-menu'
import { Toast, useDismissable } from '@/components/ui/toast'
import { AddToSlot } from './add-to-slot'
import { AuditionButton } from './audition-button'
import { carriesFiles, droppedFiles } from './dropped-files'
import { ImportPanel } from './import-panel'
import { LibraryBulk } from './library-bulk'
import { LibrarySampleEditor } from './library-sample-editor'
import { LoopSlicer } from './loop-slicer'
import { FacetChips, RoleFilter, SampleRolePicker } from './role-filters'
import { SampleList, itemFormat, withoutWav, type SampleItem } from './sample-list'
import { TagChips } from './tag-chips'
import { TagManager } from './tag-manager'
import { TagsPopover } from './tags-popover'
import { TrimEditor } from './trim-editor'
import type { AuditionController } from './types'

/**
 * The list's crates: the active Set's slots, the whole Library, Library samples no Set uses, and
 * the samples the import drawer has brought in.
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
  const imports = useImport()
  const turntable = useTurntableTracks(card)
  const audition = useAudition()
  const workspace = useWorkspace()
  const askedPersist = useRef(false)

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
      imports={imports}
      audition={audition}
      turntable={turntable}
      onFirstImport={() => {
        if (askedPersist.current || workspace.state.usage?.persisted) return
        askedPersist.current = true
        void workspace.actions.requestPersistence()
      }}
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
  turntable: ReturnType<typeof useTurntableTracks>
  /** Called before the first files are added, so the workspace can ask to persist. */
  onFirstImport: () => void
}

/** The screen, given what it shows, so it can be tried with any. */
export function SamplesView({
  card,
  set,
  usedIn,
  slots,
  imports,
  audition,
  turntable,
  onFirstImport,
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
  // The kind filters stay folded away until asked for, unless one is already on.
  const [showFacets, setShowFacets] = useState(facets.length > 0)

  const [importOpen, setImportOpen] = useState(false)
  // Files are being dragged over the screen.
  const [over, setOver] = useState(false)
  const [incoming, setIncoming] = useState<{ key: number; sources: BundleSource[] } | null>(null)

  const [editorOpen, setEditorOpen] = useState(false)
  // The open editor's close, which asks first about an unsaved edit.
  const closeEditor = useRef<() => void>(null)
  // What to do once the editor has agreed to let its edit go.
  const leaving = useRef<(() => void) | null>(null)
  // Whether it had an unsaved edit to ask about first.
  const asked = useRef(false)
  const editButton = useRef<HTMLButtonElement>(null)

  const [managing, setManaging] = useState(false)
  const [removing, setRemoving] = useState<LibrarySample | null>(null)
  const [clearing, setClearing] = useState<FilledSlotRow | null>(null)
  const [slicing, setSlicing] = useState<LibrarySample | null>(null)
  const [editingSample, setEditingSample] = useState<LibrarySample | null>(null)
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
  const importId = useId()
  const radioName = useId()

  // The slots in use, each with the Library sample its file is, if it is one.
  const listed = soundOrder?.status === 'ready' ? soundOrder.samples : library.samples
  const listedById = new Map(listed.map((sample) => [sample.id, sample]))
  const usedRows = ready
    ? slots.state.rows.filter((row): row is FilledSlotRow => Boolean(row.record))
    : []
  const sampleIdOf = (row: FilledSlotRow) => set.state.files[row.record.file.toLowerCase()]
  const rowOf = new Map<string, FilledSlotRow>()
  for (const row of usedRows) {
    const id = sampleIdOf(row)
    if (id !== undefined && !rowOf.has(id)) rowOf.set(id, row)
  }
  const everySlot: SampleItem[] = usedRows.map((row) => {
    const id = sampleIdOf(row)
    const sample = id === undefined ? undefined : (listedById.get(id) ?? setSamples.samples.get(id))
    return { id: sample?.id ?? `slot:${row.slot}`, name: row.displayName ?? '', sample, row }
  })
  // The Library's query narrows the slots too: the words by slot, name and file, and the tag, role
  // and kind filters to the slots whose sample they leave in.
  const { query } = library
  const words = searchWords(query.text ?? '')
  const narrowed = Boolean(
    query.tags?.length || query.notTags?.length || query.role || query.facets?.length,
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
  const editing = editorOpen && chosenRow !== undefined

  /**
   * Does something that may change what the open editor shows. An unsaved edit asks first, and
   * nothing happens unless it's let go.
   */
  const leaveEditor = (then: () => void) => {
    if (!editing || !closeEditor.current) return then()
    leaving.current = then
    asked.current = false
    closeEditor.current()
    // With nothing to ask about, it has closed already.
    asked.current = leaving.current !== null
  }
  const onEditorClose = () => {
    const then = leaving.current
    leaving.current = null
    if (then) {
      // The editor stays out, on whatever is chosen next, unless an edit was discarded.
      if (asked.current) setEditorOpen(false)
      then()
    } else {
      setEditorOpen(false)
      editButton.current?.focus()
    }
  }
  const choose = (id: string) => {
    if (id === chosen?.id) return
    leaveEditor(() => setChosenId(id))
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

  const setFilter = <K extends 'role' | 'facets'>(key: K, value: SampleQuery[K]) => {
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

  const putOnPads = (filled: number[]) => {
    set.actions.edit((info) => fillEmptyKeys(info, filled))
    navigate('kit')
    // The button goes with this screen, so focus moves to the one it opened.
    requestAnimationFrame(() => document.getElementById('main')?.focus())
  }

  /** Once files go into the import queue: show them as they arrive, with nothing filtered out. */
  const onAdded = () => {
    setCrateChoice('imported')
    // The newest import takes the stage, unless an editor is out on something else.
    if (!editing) setChosenId(null)
    setLike(null)
    libraryActions.setQuery({})
  }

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

  return (
    <div
      className="flex flex-1 flex-col gap-4"
      onDragOver={(event) => {
        if (!carriesFiles(event.dataTransfer)) return
        event.preventDefault()
        event.dataTransfer.dropEffect = 'copy'
        setOver(true)
        setImportOpen(true)
      }}
      onDragLeave={(event) => {
        // Only on leaving the screen, not on passing from one part of it to another.
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setOver(false)
      }}
      onDrop={(event) => {
        if (!carriesFiles(event.dataTransfer)) return
        event.preventDefault()
        setOver(false)
        void droppedFiles(event.dataTransfer).then((sources) =>
          setIncoming((current) => ({ key: (current?.key ?? 0) + 1, sources })),
        )
      }}
    >
      <h2 className="sr-only">{t('slots.title')}</h2>
      {card && <CardError card={card} />}
      {/* The open editor says it itself. */}
      {auditionError && !editing && (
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
          chosenRow
            ? () => {
                if (!editing) return setEditorOpen(true)
                leaving.current = null
                closeEditor.current?.()
              }
            : chosenSample
              ? () => {
                  setEdited(null)
                  setEditingSample(chosenSample)
                }
              : null
        }
      >
        {chosenRow && (
          <TrimEditor
            key={chosenRow.slot}
            set={set}
            record={chosenRow.record}
            wav={chosenRow.wav}
            rows={slots.state.rows}
            actions={slots.actions}
            audition={audition}
            onTagged={onTagged}
            onClose={onEditorClose}
            // The row it slides out from shuts it.
            hideClose
            // Not while it shuts, when there's nothing left to ask about.
            closeRef={editing ? closeEditor : undefined}
          />
        )}
      </NowPlaying>

      <Panel
        title={t('samples.title')}
        labelledBy={titleId}
        stickyHeader
        actions={
          <>
            <Button
              icon={importOpen ? <X size={14} aria-hidden /> : <Upload size={14} aria-hidden />}
              aria-expanded={importOpen}
              aria-controls={importId}
              onClick={() => setImportOpen(!importOpen)}
            >
              {t('samples.import')}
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
        <Drawer id={importId} open={importOpen}>
          <div className="mb-4 border-b border-border pb-4">
            <ImportPanel
              state={library}
              actions={libraryActions}
              slots={ready ? slots.state.rows : null}
              slotActions={slots.actions}
              onPutOnPads={ready && set.state.info.kit.includes(KIT_EMPTY) ? putOnPads : null}
              onFirstImport={onFirstImport}
              turntable={turntable}
              incoming={incoming}
              over={over}
              onAdded={onAdded}
            />
          </div>
        </Drawer>
        <div className="flex flex-col gap-2">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
            <div className="flex items-center gap-1">
              <Rocker
                label={t('samples.crates')}
                idBase={cratesId}
                value={crate}
                onChange={(next) =>
                  leaveEditor(() => {
                    // What's chosen stays chosen, so the stage doesn't change under the list.
                    setChosenId(chosen?.id ?? null)
                    setCrateChoice(next)
                  })
                }
                items={offered.map((name) => ({
                  id: name,
                  label: (
                    <>
                      {t(`samples.crate.${name}`)}
                      <span className="ml-1.5 inline-block font-mono font-normal tracking-normal opacity-70">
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
                {facets.length > 0
                  ? t('library.filtersOn', { count: facets.length })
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
            <FacetChips
              value={facets}
              counts={library.facetCounts}
              onChange={(next) => setFilter('facets', next)}
            />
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
              {crate === 'library' && library.total === 0 && !importOpen && (
                <Button
                  icon={<Upload size={14} aria-hidden />}
                  aria-controls={importId}
                  onClick={() => setImportOpen(true)}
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
          onClose={() => setEditingSample(null)}
          onSaved={(sample) => {
            setEditingSample(null)
            setEdited(sample.name)
            void libraryActions.refresh().then(() => leaveEditor(() => setChosenId(sample.id)))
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
          // The editor on this slot has nothing left to edit; an unsaved edit asks first.
          leaveEditor(() => slots.actions.clear(slot))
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
