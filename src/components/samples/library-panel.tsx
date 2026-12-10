/**
 * The local sample library: samples kept in this browser, ready to put on any card (§3). A list on
 * the left to search, tick and pick from, with a bar of actions for the ticked samples and a menu
 * for the whole library; on the right the picked sample alone: its waveform, details, tags and
 * actions. An empty library is just a link to Import.
 */
import {
  ArrowRight,
  AudioLines,
  Check,
  ListPlus,
  Scissors,
  SlidersHorizontal,
  Tags,
  X,
} from 'lucide-react'
import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react'
import { useTranslation } from 'react-i18next'

import type { ImportActions, ImportState } from '@/hooks/use-import'
import type { PlaceResult } from '@/hooks/use-place-on-kit'
import type { SetController } from '@/hooks/use-set'
import type { SlotsActions, SlotsState } from '@/hooks/use-slots'
import { useSoundOrder } from '@/hooks/use-sound-features'
import { useDevice } from '@/lib/device/device-provider'
import { toDeviceErrorCode, type DeviceErrorCode } from '@/lib/device/errors'
import { cn } from '@/lib/utils'
import { isOneShot } from '@/lib/workspace/facets'
import { queryAfterTagChange } from '@/lib/workspace/tags'
import type { LibrarySample, SampleQuery } from '@/lib/workspace/types'
import { computePeaks, peaksPath, type Peaks } from '@/lib/wav/peaks'
import { formatBytes, formatRate, formatSeconds } from '@/components/format'
import { errorMessage, kitKeyName } from '@/components/messages'
import { ConfirmDialog } from '@/components/ui/confirm-dialog'
import { Button, inputClass } from '@/components/ui/controls'
import { RowMenu } from '@/components/ui/row-menu'
import { Toast, useDismissable } from '@/components/ui/toast'
import { AuditionButton } from './audition-button'
import { LibraryBulk } from './library-bulk'
import { LibrarySampleEditor } from './library-sample-editor'
import { LoopSlicer } from './loop-slicer'
import { Playhead } from './playhead'
import { FacetChips, RoleFilter, SampleRolePicker } from './role-filters'
import { SampleTags } from './sample-tags'
import { TagChips } from './tag-chips'
import { TagManager } from './tag-manager'
import { TagsPopover } from './tags-popover'
import type { AuditionController } from './types'

interface LibraryPanelProps {
  state: ImportState
  actions: ImportActions
  /** Free slots to offer, or null when no card is open. */
  slots: SlotsState['rows'] | null
  slotActions: SlotsActions
  /** The active Set, for slicing a loop onto its kit; null when none is ready. */
  set?: SetController | null
  audition: AuditionController
  /** Goes to the Import tab, offered while the library is empty. */
  onImport: () => void
  /**
   * How many Sets use each sample, by id; a sample not listed is used by none. Without it the
   * panel shows no usage and offers no "Remove unused samples".
   */
  usedIn?: ReadonlyMap<string, number>
}

const box = 'flex min-w-0 flex-col rounded-sm border border-border bg-surface p-4'

/** Waveform columns; the view stretches them to the panel width. */
const WAVE_BUCKETS = 240

/**
 * The picked sample's waveform, read from its MD-7 copy, with a playhead while it plays. Key it by
 * the sample's id so a new pick starts from a flat line.
 */
function SampleWave({
  sample,
  playing,
  position,
}: {
  sample: LibrarySample
  playing: boolean
  position: () => number | null
}) {
  const { t } = useTranslation()
  const { library } = useDevice()
  const [peaks, setPeaks] = useState<Peaks | null>(null)
  const [failed, setFailed] = useState(false)
  const { info } = sample.md7

  useEffect(() => {
    let live = true
    library
      .readMd7(sample.id)
      .then((bytes) => {
        if (live) setPeaks(computePeaks(bytes, info, WAVE_BUCKETS))
      })
      .catch(() => {
        if (live) setFailed(true)
      })
    return () => {
      live = false
    }
  }, [library, sample.id, info])

  return (
    <div className="relative h-16 min-w-0 flex-1 overflow-hidden rounded-sm border border-border bg-background">
      <svg
        aria-hidden
        viewBox={`0 0 ${WAVE_BUCKETS} 100`}
        preserveAspectRatio="none"
        className="absolute inset-0 size-full text-glow"
      >
        {peaks ? (
          <path d={peaksPath(peaks)} stroke="currentColor" strokeWidth={1} fill="none" />
        ) : (
          <path d={`M0 50H${WAVE_BUCKETS}`} stroke="currentColor" strokeWidth={1} opacity={0.4} />
        )}
      </svg>
      {failed && (
        <p className="relative px-2 py-1 text-xs text-muted-foreground">
          {t('library.noWaveform')}
        </p>
      )}
      <Playhead active={playing} position={position} frames={info.frames} />
    </div>
  )
}

function AddToSlot({
  sampleId,
  name,
  free,
  slotActions,
}: {
  sampleId: string
  name: string
  free: number[]
  slotActions: SlotsActions
}) {
  const { t } = useTranslation()
  const [slot, setSlot] = useState<number | null>(null)
  const [busy, setBusy] = useState(false)
  const chosen = slot !== null && free.includes(slot) ? slot : free[0]
  if (chosen === undefined) {
    return <p className="text-sm text-muted-foreground">{t('library.noFreeSlot')}</p>
  }
  return (
    <span className="flex items-center gap-1">
      <Button
        variant="primary"
        icon={<ListPlus size={14} aria-hidden />}
        onClick={() => {
          if (busy) return
          setBusy(true)
          void slotActions.assignSample(chosen, sampleId).finally(() => setBusy(false))
        }}
      >
        {t('library.addToSlot')}
      </Button>
      <select
        aria-label={t('library.slotFor', { name })}
        className={inputClass}
        value={chosen}
        onChange={(event) => setSlot(Number(event.target.value))}
      >
        {free.map((value) => (
          <option key={value} value={value}>
            {value}
          </option>
        ))}
      </select>
    </span>
  )
}

export function LibraryPanel({
  state,
  actions,
  slots,
  slotActions,
  set = null,
  audition,
  onImport,
  usedIn,
}: LibraryPanelProps) {
  const { t, i18n } = useTranslation()
  const headingId = useId()
  const radioName = useId()
  const free = slots?.filter((row) => !row.record).map((row) => row.slot) ?? []
  const device = useDevice()
  const [bulkError, setBulkError] = useState<DeviceErrorCode | null>(null)
  // Ticked samples, kept while a search hides them; only the ones shown count.
  const [ticked, setTicked] = useState<ReadonlySet<string>>(new Set())
  // The row whose checkbox is the list's one tab stop.
  const [tickFocus, setTickFocus] = useState(0)
  const tickBoxes = useRef<(HTMLInputElement | null)[]>([])
  const selectAll = useRef<HTMLInputElement>(null)
  const [pickedId, setPickedId] = useState<string | null>(null)
  const [removing, setRemoving] = useState<LibrarySample | null>(null)
  const [slicing, setSlicing] = useState<LibrarySample | null>(null)
  const [managing, setManaging] = useState(false)
  const [editing, setEditing] = useState<LibrarySample | null>(null)
  // The name the last edit was saved as, to say so.
  const [edited, setEdited] = useState<string | null>(null)
  const [made, setMade] = useState<{ name: string; count: number; result: PlaceResult } | null>(
    null,
  )
  // The unused samples the confirm dialog asks about, and how many the last run removed.
  const [unused, setUnused] = useState<LibrarySample[] | null>(null)
  const [removedUnused, setRemovedUnused] = useState<number | null>(null)
  // How many samples the last Give samples their suggested roles changed.
  const [accepted, setAccepted] = useState<number | null>(null)
  const [listError, dismissListError] = useDismissable(state.error)
  // More like this (docs/plan/tagging.md §5.1): the sample the list is ordered by sound against.
  const [like, setLike] = useState<LibrarySample | null>(null)
  const soundOrder = useSoundOrder(like, state.samples)
  const listed = soundOrder?.status === 'ready' ? soundOrder.samples : state.samples
  const count = listed.length
  const tickedShown = listed.filter((sample) => ticked.has(sample.id))
  const tickStop = Math.min(tickFocus, count - 1)

  useEffect(() => {
    if (selectAll.current) {
      selectAll.current.indeterminate = tickedShown.length > 0 && tickedShown.length < count
    }
  })

  const tick = (ids: readonly string[], on: boolean) =>
    setTicked((current) => {
      const next = new Set(current)
      for (const id of ids) {
        if (on) next.add(id)
        else next.delete(id)
      }
      return next
    })

  /** The tick boxes are one tab stop: the arrow keys, Home and End move along them. */
  const moveTick = (event: KeyboardEvent, index: number) => {
    const to = {
      ArrowDown: Math.min(index + 1, count - 1),
      ArrowUp: Math.max(index - 1, 0),
      Home: 0,
      End: count - 1,
    }[event.key]
    if (to === undefined) return
    event.preventDefault()
    setTickFocus(to)
    tickBoxes.current[to]?.focus()
  }

  const required = state.query.tags ?? []
  const excluded = state.query.notTags ?? []
  const facets = state.query.facets ?? []
  // Nothing to search, filter or pick: not the same as a search that matches nothing.
  const empty = state.total === 0
  // The kind filters stay folded away until asked for, unless one is already on.
  const [showFacets, setShowFacets] = useState(facets.length > 0)
  /** The query with `key` set, or left out when `value` is empty. */
  const setFilter = <K extends 'role' | 'facets'>(key: K, value: SampleQuery[K]) => {
    const { [key]: _old, ...rest } = state.query
    const unset = value === undefined || (Array.isArray(value) && value.length === 0)
    actions.setQuery(unset ? rest : { ...rest, [key]: value })
  }
  const setTagFilter = (tags: string[], notTags: string[]) => {
    const { tags: _tags, notTags: _notTags, ...rest } = state.query
    const next: SampleQuery = {
      ...rest,
      ...(tags.length > 0 ? { tags } : {}),
      ...(notTags.length > 0 ? { notTags } : {}),
    }
    actions.setQuery(next)
  }
  // The newest import still in the queue, so a sample just imported is ready to place.
  const importedId = state.items.findLast((item) => item.status === 'done')?.sample?.id
  // The picked sample, else the newest import, else the first one shown when the pick was removed
  // or filtered out.
  const picked =
    listed.find((sample) => sample.id === pickedId) ??
    listed.find((sample) => sample.id === importedId) ??
    listed[0]

  // What the Tags… beside "No tags yet" tags: the ticked samples, else the picked one.
  const firstTargets = tickedShown.length > 0 ? tickedShown : picked ? [picked] : []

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

  const acceptSuggested = async () => {
    setAccepted(null)
    setAccepted(await actions.acceptSuggestedRoles())
  }

  const removeUnused = async (samples: readonly LibrarySample[]) => {
    let removed = 0
    for (const sample of samples) {
      if (audition.state.playing === `sample:${sample.id}`) audition.actions.stop()
      if (await actions.removeSample(sample.id)) removed++
    }
    setRemovedUnused(removed)
  }

  return (
    // Fills the tab panel, so both boxes run as far down as the tab rail's divider.
    <section
      aria-labelledby={headingId}
      className={cn('grid h-full gap-4', !empty && 'md:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)]')}
    >
      <h2 id={headingId} className="sr-only">
        {t('library.title')}
      </h2>

      <div className={box}>
        <div hidden={empty} className={cn(!empty && 'mb-3 flex flex-col gap-2')}>
          <div className="flex flex-wrap gap-2">
            <input
              type="search"
              aria-label={t('library.search')}
              placeholder={t('library.search')}
              className={`${inputClass} min-w-0 flex-1`}
              value={state.query.text ?? ''}
              onChange={(event) => actions.setQuery({ ...state.query, text: event.target.value })}
            />
            <RoleFilter
              value={state.query.role}
              counts={state.roles}
              onChange={(role) => setFilter('role', role)}
            />
            <Button
              icon={<SlidersHorizontal size={14} aria-hidden />}
              aria-expanded={showFacets}
              aria-controls={`${headingId}-facets`}
              onClick={() => setShowFacets(!showFacets)}
            >
              {facets.length > 0
                ? t('library.filtersOn', { count: facets.length })
                : t('library.filters')}
            </Button>
            {state.tags.length > 0 && (
              <Button icon={<Tags size={14} aria-hidden />} onClick={() => setManaging(true)}>
                {t('library.manageTags')}
              </Button>
            )}
          </div>
          {state.tags.length === 0 && count > 0 && (
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
              <span>{t('library.noTagsYet')}</span>
              {firstTargets.length > 0 && (
                <TagsPopover
                  targets={firstTargets}
                  tags={state.tags}
                  onTag={(tag, on) =>
                    actions.tagSamples(
                      firstTargets.map((sample) => sample.id),
                      tag,
                      on,
                    )
                  }
                  label={
                    tickedShown.length > 0
                      ? t('library.bulk.tagsTitle', { count: tickedShown.length })
                      : t('tagPicker.title', { name: picked?.name ?? '' })
                  }
                />
              )}
            </div>
          )}
          <TagChips
            tags={state.tags}
            facets={state.facets}
            required={required}
            excluded={excluded}
            onChange={setTagFilter}
          />
          <div id={`${headingId}-facets`} hidden={!showFacets}>
            <FacetChips
              value={facets}
              counts={state.facetCounts}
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
        {/* Hidden rather than gone, so it can still say what removing the last samples did. */}
        <div hidden={empty}>
          <LibraryBulk
            targets={tickedShown}
            shown={count}
            tags={state.tags}
            actions={actions}
            free={slots ? free : null}
            slotActions={slotActions}
            audition={audition}
            {...(usedIn ? { usedIn } : {})}
            onUntick={(ids) => tick(ids, false)}
            leading={
              count > 0 && (
                <input
                  ref={selectAll}
                  type="checkbox"
                  aria-label={t('library.tickAll')}
                  className="size-4 shrink-0 accent-accent"
                  checked={tickedShown.length === count}
                  onChange={(event) =>
                    tick(
                      listed.map((sample) => sample.id),
                      event.target.checked,
                    )
                  }
                />
              )
            }
            trailing={
              <RowMenu
                label={t('library.listMenu')}
                items={[
                  {
                    label: t('library.acceptSuggested'),
                    onSelect: () => void acceptSuggested(),
                  },
                  ...(usedIn
                    ? [{ label: t('library.removeUnused'), onSelect: () => void askRemoveUnused() }]
                    : []),
                ]}
              />
            }
          />
        </div>
        {like && (
          <div className="mb-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
            <span role="status" className="min-w-0 flex-1 text-muted-foreground">
              {soundOrder?.status === 'ready'
                ? t('soundMatch.ordered', { name: like.name, count })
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
        {empty ? (
          <div className="flex flex-col items-start gap-3">
            <p className="text-sm text-muted-foreground">{t('library.empty')}</p>
            <button
              type="button"
              className="inline-flex items-center gap-1.5 rounded-sm text-sm text-glow underline underline-offset-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-glow"
              onClick={onImport}
            >
              {t('library.goToImport')}
              <ArrowRight size={14} aria-hidden />
            </button>
          </div>
        ) : count === 0 ? (
          <p className="text-sm text-muted-foreground">{t('library.noMatch')}</p>
        ) : (
          <fieldset className="-mx-1 flex flex-col gap-0.5">
            <legend className="sr-only">{t('library.list')}</legend>
            {listed.map((sample, index) => {
              const { info } = sample.md7
              const isPicked = sample.id === picked?.id
              return (
                <div key={sample.id} className="group flex items-center gap-2 pl-1">
                  <input
                    ref={(element) => {
                      tickBoxes.current[index] = element
                    }}
                    type="checkbox"
                    className="size-4 shrink-0 accent-accent"
                    aria-label={t('library.tick', { name: sample.name })}
                    tabIndex={index === tickStop ? 0 : -1}
                    checked={ticked.has(sample.id)}
                    onFocus={() => setTickFocus(index)}
                    onKeyDown={(event) => moveTick(event, index)}
                    onChange={(event) => tick([sample.id], event.target.checked)}
                  />
                  <AuditionButton
                    playing={audition.state.playing === `sample:${sample.id}`}
                    label={t('library.audition', { name: sample.name })}
                    onPlay={() => void audition.actions.playSample(sample.id)}
                    onStop={audition.actions.stop}
                  />
                  <label
                    className={cn(
                      'flex min-w-0 flex-1 cursor-pointer items-center gap-2 rounded-sm px-2 py-1.5 text-sm has-focus-visible:outline-2 has-focus-visible:outline-glow',
                      isPicked ? 'bg-raised' : 'hover:bg-raised',
                    )}
                  >
                    <input
                      type="radio"
                      name={radioName}
                      className="sr-only"
                      checked={isPicked}
                      onChange={() => setPickedId(sample.id)}
                    />
                    <span className="flex min-w-0 flex-1 flex-col">
                      <span className="truncate text-heading">{sample.name}</span>
                      <span className="text-xs text-muted-foreground">
                        {sample.role && `${t(`roles.${sample.role}`)} · `}
                        {formatSeconds(t, info.frames, info.sampleRate, i18n.language)} ·{' '}
                        {formatRate(t, info.sampleRate, info.channels, i18n.language)}
                        {usedIn &&
                          ` · ${t('library.usedIn', { count: usedIn.get(sample.id) ?? 0 })}`}
                      </span>
                      {sample.tags.length > 0 && (
                        <span className="mt-1 flex flex-wrap gap-1">
                          {sample.tags.map((tag) => (
                            <span
                              key={tag}
                              title={tag}
                              className="max-w-48 truncate rounded-full border border-border px-1.5 text-xs text-muted-foreground"
                            >
                              {tag}
                            </span>
                          ))}
                        </span>
                      )}
                    </span>
                    {isPicked && (
                      <Check
                        size={14}
                        aria-hidden
                        className="shrink-0 text-glow motion-safe:animate-tick"
                      />
                    )}
                  </label>
                  <TagsPopover
                    targets={[sample]}
                    tags={state.tags}
                    onTag={(tag, on) => actions.tagSamples([sample.id], tag, on)}
                    label={t('tagPicker.title', { name: sample.name })}
                    variant="quiet"
                    // Shown on the picked row, and on others under the pointer or while open; only
                    // the picked row's is a tab stop.
                    className={cn(
                      'shrink-0 px-2',
                      !isPicked &&
                        'opacity-0 group-hover:opacity-100 focus-visible:opacity-100 aria-expanded:opacity-100',
                    )}
                    triggerProps={{ tabIndex: isPicked ? 0 : -1 }}
                  />
                </div>
              )
            })}
          </fieldset>
        )}
      </div>

      <div hidden={empty} className={cn(!empty && box)}>
        {picked && (
          <section aria-labelledby={`${headingId}-picked`}>
            <div className="flex items-center gap-2">
              <h3
                id={`${headingId}-picked`}
                className="min-w-0 flex-1 truncate text-lg text-heading"
              >
                {picked.name}
              </h3>
              <RowMenu
                label={t('library.sampleMenu', { name: picked.name })}
                items={[
                  isOneShot(picked)
                    ? { label: t('soundMatch.moreLikeThis'), onSelect: () => setLike(picked) }
                    : {
                        label: t('soundMatch.moreLikeThis'),
                        disabled: true,
                        description: t('soundMatch.onlyOneShots'),
                        onSelect: () => {},
                      },
                  {
                    label: t('library.removeItem'),
                    danger: true,
                    onSelect: () => setRemoving(picked),
                  },
                ]}
              />
            </div>
            <div className="mt-3 flex items-center gap-3">
              <AuditionButton
                playing={audition.state.playing === `sample:${picked.id}`}
                label={t('library.audition', { name: picked.name })}
                onPlay={() => void audition.actions.playSample(picked.id)}
                onStop={audition.actions.stop}
              />
              <SampleWave
                key={picked.id}
                sample={picked}
                playing={audition.state.playing === `sample:${picked.id}`}
                position={audition.actions.position}
              />
            </div>
            <dl className="mt-3 grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1 text-sm">
              <dt className="text-muted-foreground">{t('library.length')}</dt>
              <dd>
                {formatSeconds(
                  t,
                  picked.md7.info.frames,
                  picked.md7.info.sampleRate,
                  i18n.language,
                )}
              </dd>
              <dt className="text-muted-foreground">{t('library.format')}</dt>
              <dd>
                {formatRate(t, picked.md7.info.sampleRate, picked.md7.info.channels, i18n.language)}
              </dd>
              <dt className="text-muted-foreground">{t('library.size')}</dt>
              <dd>{formatBytes(t, picked.md7.bytes, i18n.language)}</dd>
              <dt className="text-muted-foreground">{t('library.original')}</dt>
              <dd className="truncate">{picked.source.fileName}</dd>
              {picked.derivedFrom && (
                <>
                  <dt className="text-muted-foreground">{t('library.madeFrom')}</dt>
                  <dd className="truncate">{picked.derivedFrom.name}</dd>
                </>
              )}
              {usedIn && (
                <>
                  <dt className="text-muted-foreground">{t('library.usedInLabel')}</dt>
                  <dd>{t('library.usedIn', { count: usedIn.get(picked.id) ?? 0 })}</dd>
                </>
              )}
              <dt className="self-center text-muted-foreground">{t('library.role')}</dt>
              <dd>
                <SampleRolePicker
                  sample={picked}
                  onChange={(role) => void actions.setRole([picked.id], role)}
                />
              </dd>
              <dt className="self-center text-muted-foreground">{t('library.tags')}</dt>
              <dd>
                <SampleTags
                  key={picked.id}
                  sample={picked}
                  tags={state.tags}
                  onTag={(tag, on) => actions.tagSamples([picked.id], tag, on)}
                />
              </dd>
            </dl>
            {made && (
              <Toast onDismiss={() => setMade(null)} autoDismiss={made.result.complete}>
                {made.result.complete
                  ? t('library.made', {
                      count: made.count,
                      name: made.name,
                      first: kitKeyName(made.result.placed[0]?.key ?? 0),
                      last: kitKeyName(made.result.placed.at(-1)?.key ?? 0),
                    })
                  : t('library.madeIncomplete', {
                      placed: made.result.placed.length,
                      count: made.count,
                    })}
              </Toast>
            )}
            {edited && (
              <Toast onDismiss={() => setEdited(null)} autoDismiss>
                {t('library.edited', { name: edited })}
              </Toast>
            )}
            <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-border pt-4">
              {slots ? (
                <AddToSlot
                  key={picked.id}
                  sampleId={picked.id}
                  name={picked.name}
                  free={free}
                  slotActions={slotActions}
                />
              ) : (
                <p className="w-full text-sm text-muted-foreground">{t('library.noCard')}</p>
              )}
              <Button
                icon={<AudioLines size={14} aria-hidden />}
                aria-label={t('library.editLabel', { name: picked.name })}
                onClick={() => {
                  setEdited(null)
                  setEditing(picked)
                }}
              >
                {t('library.edit')}
              </Button>
              <Button
                icon={<Scissors size={14} aria-hidden />}
                aria-label={t('library.sliceLabel', { name: picked.name })}
                aria-disabled={set ? undefined : true}
                aria-describedby={set ? undefined : `${headingId}-slice-why`}
                className={cn(!set && 'opacity-50')}
                onClick={() => {
                  if (!set) return
                  setMade(null)
                  setSlicing(picked)
                }}
              >
                {t('library.slice')}
              </Button>
              <span id={`${headingId}-slice-why`} hidden>
                {t('library.sliceNeedsSet')}
              </span>
            </div>
          </section>
        )}
      </div>

      {slicing && set && (
        <LoopSlicer
          key={slicing.id}
          sample={slicing}
          set={set}
          slotActions={slotActions}
          audition={audition}
          onClose={() => setSlicing(null)}
          onMade={(result) => {
            setMade({ name: slicing.name, count: result.placed.length, result })
            setSlicing(null)
            void actions.refresh()
          }}
        />
      )}
      {managing && (
        <TagManager
          tags={state.tags}
          onClose={() => setManaging(false)}
          onChanged={async (change, complete) => {
            // A new query lists again by itself; otherwise list again to show what did change.
            if (complete) {
              actions.setQuery(
                queryAfterTagChange(
                  state.query,
                  change.tag,
                  change.kind === 'delete' ? null : change.to,
                ),
              )
            } else {
              await actions.refresh()
            }
          }}
        />
      )}
      {editing && (
        <LibrarySampleEditor
          key={editing.id}
          sample={editing}
          audition={audition}
          onClose={() => setEditing(null)}
          onSaved={(sample) => {
            setEditing(null)
            setEdited(sample.name)
            setPickedId(sample.id)
            void actions.refresh()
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
          void actions.removeSample(removing.id)
          setRemoving(null)
        }}
      >
        {t('library.removeBody', { name: removing?.name ?? '' })}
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
    </section>
  )
}
