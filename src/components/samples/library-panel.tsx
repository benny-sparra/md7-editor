/**
 * The local sample library: samples kept in this browser, ready to put on any card (§3). A list on
 * the left to search and pick from, and on the right the picked sample's details and actions, the
 * actions for every sample shown, and how much browser storage the library uses.
 */
import { Check, Download, ListPlus, Play, Square, Trash2 } from 'lucide-react'
import { useId, useState } from 'react'
import { useTranslation } from 'react-i18next'

import type { ImportActions, ImportState } from '@/hooks/use-import'
import type { SlotsActions, SlotsState } from '@/hooks/use-slots'
import type { WorkspaceState } from '@/hooks/use-workspace'
import { useDevice } from '@/lib/device/device-provider'
import { toDeviceErrorCode, type DeviceErrorCode } from '@/lib/device/errors'
import { cn } from '@/lib/utils'
import type { LibrarySample } from '@/lib/workspace/types'
import { buildLibraryZip, libraryZipName } from '@/lib/workspace/sample-bundle'
import { formatBytes, formatRate, formatSeconds } from '@/components/format'
import { errorMessage } from '@/components/messages'
import { Button, Notice, inputClass } from '@/components/ui/controls'
import { DiscIcon } from '@/components/ui/disc'
import { AuditionButton } from './audition-button'
import type { AuditionController } from './types'

interface LibraryPanelProps {
  state: ImportState
  actions: ImportActions
  /** Free slots to offer, or null when no card is open. */
  slots: SlotsState['rows'] | null
  slotActions: SlotsActions
  audition: AuditionController
  workspace: WorkspaceState
}

const box = 'flex min-w-0 flex-col rounded-sm border border-border bg-surface p-4'
const sectionLabel = 'mb-2 text-xs font-medium tracking-widest text-muted-foreground uppercase'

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
  audition,
  workspace,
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
  const count = state.samples.length
  // The picked sample, or the first one shown when the pick was removed or filtered out.
  const picked = state.samples.find((sample) => sample.id === pickedId) ?? state.samples[0]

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

  const playButton = (sample: LibrarySample) => {
    const playing = audition.state.playing === `sample:${sample.id}`
    return (
      <Button
        variant="secondary"
        aria-label={playing ? t('audition.stop') : t('library.audition', { name: sample.name })}
        icon={playing ? <Square size={14} aria-hidden /> : <Play size={14} aria-hidden />}
        onClick={() =>
          playing ? audition.actions.stop() : void audition.actions.playSample(sample.id)
        }
      >
        {playing ? t('audition.stop') : t('library.play')}
      </Button>
    )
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
        {state.error && (
          <Notice tone="error" role="alert" className="mb-2">
            {errorMessage(t, state.error)}
          </Notice>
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
            <div className="mt-4 flex flex-wrap gap-2">
              {playButton(picked)}
              <Button
                icon={<Trash2 size={14} aria-hidden />}
                aria-label={t('library.remove', { name: picked.name })}
                onClick={() => void actions.removeSample(picked.id)}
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
              <Notice tone="error" role="alert" className="mb-2">
                {errorMessage(t, bulkError)}
              </Notice>
            )}
            {added && (
              <Notice tone="info" role="status" className="mb-2">
                {t('library.addedAll', { count: added.added })}{' '}
                {added.left > 0 && t('library.notAdded', { count: added.left })}
              </Notice>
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
    </section>
  )
}
