/**
 * The local sample library: samples kept in this browser, ready to put on any card (§3). A list on
 * the left to search and pick from, and on the right the picked sample's waveform, details and
 * actions, the actions for every sample shown, and how much browser storage the library uses.
 */
import { Check, Download, Eraser, ListPlus, Scissors, Trash2 } from 'lucide-react'
import { useEffect, useId, useState } from 'react'
import { useTranslation } from 'react-i18next'

import type { ImportActions, ImportState } from '@/hooks/use-import'
import type { PlaceResult } from '@/hooks/use-place-on-kit'
import type { SetController } from '@/hooks/use-set'
import type { SlotsActions, SlotsState } from '@/hooks/use-slots'
import type { WorkspaceState } from '@/hooks/use-workspace'
import { useDevice } from '@/lib/device/device-provider'
import { toDeviceErrorCode, type DeviceErrorCode } from '@/lib/device/errors'
import { cn } from '@/lib/utils'
import type { LibrarySample } from '@/lib/workspace/types'
import { buildLibraryZip, libraryZipName } from '@/lib/workspace/sample-bundle'
import { computePeaks, peaksPath, type Peaks } from '@/lib/wav/peaks'
import { formatBytes, formatRate, formatSeconds } from '@/components/format'
import { errorMessage, kitKeyName } from '@/components/messages'
import { ConfirmDialog } from '@/components/ui/confirm-dialog'
import { Button, inputClass } from '@/components/ui/controls'
import { DiscIcon } from '@/components/ui/disc'
import { Toast, useDismissable } from '@/components/ui/toast'
import { AuditionButton } from './audition-button'
import { LoopSlicer } from './loop-slicer'
import { Playhead } from './playhead'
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
  workspace: WorkspaceState
  /**
   * How many Sets use each sample, by id; a sample not listed is used by none. Without it the
   * panel shows no usage and offers no "Remove unused samples".
   */
  usedIn?: ReadonlyMap<string, number>
}

const box = 'flex min-w-0 flex-col rounded-sm border border-border bg-surface p-4'
const sectionLabel = 'mb-2 text-xs font-medium tracking-widest text-muted-foreground uppercase'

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
    <span className="flex items-center gap-2">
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
      <Button
        disabled={busy}
        onClick={() => {
          setBusy(true)
          void slotActions.assignSample(chosen, sampleId).finally(() => setBusy(false))
        }}
      >
        {t('library.addToSlot')}
      </Button>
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
  workspace,
  usedIn,
}: LibraryPanelProps) {
  const { t, i18n } = useTranslation()
  const headingId = useId()
  const radioName = useId()
  const free = slots?.filter((row) => !row.record).map((row) => row.slot) ?? []
  const { usage } = workspace
  const device = useDevice()
  const [busy, setBusy] = useState<'export' | 'add' | null>(null)
  const [bulkError, setBulkError] = useState<DeviceErrorCode | null>(null)
  const [added, setAdded] = useState<{ added: number; left: number } | null>(null)
  const [pickedId, setPickedId] = useState<string | null>(null)
  const [removing, setRemoving] = useState<LibrarySample | null>(null)
  const [slicing, setSlicing] = useState<LibrarySample | null>(null)
  const [made, setMade] = useState<{ name: string; count: number; result: PlaceResult } | null>(
    null,
  )
  // The unused samples the confirm dialog asks about, and how many the last run removed.
  const [unused, setUnused] = useState<LibrarySample[] | null>(null)
  const [removedUnused, setRemovedUnused] = useState<number | null>(null)
  const [listError, dismissListError] = useDismissable(state.error)
  const count = state.samples.length
  // The newest import still in the queue, so a sample just imported is ready to place.
  const importedId = state.items.findLast((item) => item.status === 'done')?.sample?.id
  // The picked sample, else the newest import, else the first one shown when the pick was removed
  // or filtered out.
  const picked =
    state.samples.find((sample) => sample.id === pickedId) ??
    state.samples.find((sample) => sample.id === importedId) ??
    state.samples[0]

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
      if (await actions.removeSample(sample.id)) removed++
    }
    setRemovedUnused(removed)
  }

  /** Exports the samples shown, so a search narrows the export. */
  const exportAll = async () => {
    setBusy('export')
    setBulkError(null)
    try {
      const zip = await buildLibraryZip(device.library, state.samples)
      device.download(zip, libraryZipName(), 'application/zip')
    } catch (failure) {
      setBulkError(toDeviceErrorCode(failure))
    } finally {
      setBusy(null)
    }
  }

  /** Puts the samples shown into free slots, in order, until the slots run out. */
  const addAll = async () => {
    setBusy('add')
    setAdded(null)
    let done = 0
    const queue = [...free]
    for (const sample of state.samples) {
      const slot = queue.shift()
      if (slot === undefined) break
      if (await slotActions.assignSample(slot, sample.id)) done++
    }
    setAdded({ added: done, left: count - done })
    setBusy(null)
  }

  return (
    // Fills the tab panel, so both boxes run as far down as the tab rail's divider.
    <section
      aria-labelledby={headingId}
      className="grid h-full gap-4 md:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)]"
    >
      <h2 id={headingId} className="sr-only">
        {t('library.title')}
      </h2>

      <div className={box}>
        <input
          type="search"
          aria-label={t('library.search')}
          placeholder={t('library.search')}
          className={`${inputClass} mb-3 w-full`}
          value={state.query.text ?? ''}
          onChange={(event) => actions.setQuery({ ...state.query, text: event.target.value })}
        />
        {listError && (
          <Toast tone="error" onDismiss={dismissListError}>
            {errorMessage(t, listError)}
          </Toast>
        )}
        {count === 0 ? (
          <p className="text-sm text-muted-foreground">{t('library.empty')}</p>
        ) : (
          <fieldset className="-mx-1 flex flex-col gap-0.5">
            <legend className="sr-only">{t('library.list')}</legend>
            {state.samples.map((sample) => {
              const { info } = sample.md7
              const isPicked = sample.id === picked?.id
              return (
                <div key={sample.id} className="flex items-center gap-2 pl-1">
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
                        {formatSeconds(t, info.frames, info.sampleRate, i18n.language)} ·{' '}
                        {formatRate(t, info.sampleRate, info.channels, i18n.language)}
                        {usedIn &&
                          ` · ${t('library.usedIn', { count: usedIn.get(sample.id) ?? 0 })}`}
                      </span>
                    </span>
                    {isPicked && (
                      <Check
                        size={14}
                        aria-hidden
                        className="shrink-0 text-glow motion-safe:animate-tick"
                      />
                    )}
                  </label>
                </div>
              )
            })}
          </fieldset>
        )}
      </div>

      <div className={box}>
        {picked ? (
          <section aria-labelledby={`${headingId}-picked`}>
            <h3 id={`${headingId}-picked`} className="truncate text-lg text-heading">
              {picked.name}
            </h3>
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
            <div className="mt-4 flex flex-wrap gap-2">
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
              <Button
                icon={<Trash2 size={14} aria-hidden />}
                aria-label={t('library.remove', { name: picked.name })}
                onClick={() => setRemoving(picked)}
              >
                {t('library.removeShort')}
              </Button>
            </div>
            <div className="mt-4">
              <p className={sectionLabel}>{t('library.putInSlot')}</p>
              {slots ? (
                <AddToSlot
                  key={picked.id}
                  sampleId={picked.id}
                  name={picked.name}
                  free={free}
                  slotActions={slotActions}
                />
              ) : (
                <p className="text-sm text-muted-foreground">{t('library.noCard')}</p>
              )}
            </div>
          </section>
        ) : (
          <p className="text-sm text-muted-foreground">{t('library.nothingPicked')}</p>
        )}

        {count > 0 && (
          <div className="mt-4 border-t border-border pt-4">
            <p className={sectionLabel}>{t('library.allShown', { count })}</p>
            {bulkError && (
              <Toast tone="error" onDismiss={() => setBulkError(null)}>
                {errorMessage(t, bulkError)}
              </Toast>
            )}
            {added && (
              <Toast onDismiss={() => setAdded(null)} autoDismiss>
                {t('library.addedAll', { count: added.added })}{' '}
                {added.left > 0 && t('library.notAdded', { count: added.left })}
              </Toast>
            )}
            <div className="flex flex-wrap gap-2">
              {slots && (
                <Button
                  icon={<ListPlus size={16} aria-hidden />}
                  disabled={busy !== null || free.length === 0}
                  onClick={() => void addAll()}
                >
                  {t('library.addAll', { count })}
                </Button>
              )}
              <Button
                icon={busy === 'export' ? <DiscIcon turning /> : <Download size={16} aria-hidden />}
                disabled={busy !== null}
                onClick={() => void exportAll()}
              >
                {busy === 'export' ? t('library.exporting') : t('library.export', { count })}
              </Button>
            </div>
          </div>
        )}

        {usedIn && (
          <div className="mt-4 flex flex-col items-start gap-2 border-t border-border pt-4">
            {removedUnused !== null && (
              <Toast onDismiss={() => setRemovedUnused(null)} autoDismiss>
                {t('library.removedUnused', { count: removedUnused })}
              </Toast>
            )}
            <Button
              icon={<Eraser size={16} aria-hidden />}
              disabled={busy !== null}
              onClick={() => void askRemoveUnused()}
            >
              {t('library.removeUnused')}
            </Button>
            {unused?.length === 0 && (
              <Toast onDismiss={() => setUnused(null)} autoDismiss>
                {t('library.removeUnusedNone')}
              </Toast>
            )}
          </div>
        )}

        {usage && (
          <p className="mt-auto pt-4 text-xs text-muted-foreground">
            {t('library.usage', {
              used: formatBytes(t, usage.used, i18n.language),
              quota: formatBytes(t, usage.quota, i18n.language),
            })}{' '}
            {usage.persisted ? t('library.persisted') : t('library.notPersisted')}
          </p>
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
