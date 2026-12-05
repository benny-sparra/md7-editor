/**
 * What the Library can do to many samples at once: the ones ticked in the list, or with none
 * ticked, every one shown. Put them in free slots, export them, tag or untag them, or remove the
 * ticked ones after asking.
 */
import { Download, ListPlus, Tag, Trash2, X } from 'lucide-react'
import { useId, useState } from 'react'
import { useTranslation } from 'react-i18next'

import type { ImportActions } from '@/hooks/use-import'
import type { SlotsActions } from '@/hooks/use-slots'
import { useDevice } from '@/lib/device/device-provider'
import { toDeviceErrorCode, type DeviceErrorCode } from '@/lib/device/errors'
import { cn } from '@/lib/utils'
import { countTags, type TagCount } from '@/lib/workspace/tags'
import type { LibrarySample } from '@/lib/workspace/types'
import { buildLibraryZip, libraryZipName } from '@/lib/workspace/sample-bundle'
import { errorMessage } from '@/components/messages'
import { ConfirmDialog } from '@/components/ui/confirm-dialog'
import { Button, inputClass } from '@/components/ui/controls'
import { DiscIcon } from '@/components/ui/disc'
import { Toast } from '@/components/ui/toast'
import type { AuditionController } from './types'

/** How many names the remove dialog lists before saying how many more. */
const NAMES_SHOWN = 6

interface LibraryBulkProps {
  /** The samples the actions apply to: those ticked, or every one shown when none are. */
  targets: readonly LibrarySample[]
  /** True when `targets` are the ticked samples rather than all those shown. */
  ticked: boolean
  actions: ImportActions
  /** Free slots, or null when no card is open. */
  free: number[] | null
  slotActions: SlotsActions
  audition: AuditionController
  usedIn?: ReadonlyMap<string, number>
  /** Every tag in the library, offered as the New tag field types. */
  tags: readonly TagCount[]
  /** Called with the ids removed, so the list can untick them. */
  onRemoved: (ids: string[]) => void
  sectionLabel: string
}

type Done =
  | { kind: 'added'; added: number; left: number }
  | { kind: 'tagged' | 'untagged'; count: number; tag: string }
  | { kind: 'removed'; count: number }

export function LibraryBulk({
  targets,
  ticked,
  actions,
  free,
  slotActions,
  audition,
  usedIn,
  tags,
  onRemoved,
  sectionLabel,
}: LibraryBulkProps) {
  const { t, i18n } = useTranslation()
  const device = useDevice()
  const id = useId()
  const [busy, setBusy] = useState<'export' | 'add' | 'tag' | 'remove' | null>(null)
  const [error, setError] = useState<DeviceErrorCode | null>(null)
  const [done, setDone] = useState<Done | null>(null)
  const [newTag, setNewTag] = useState('')
  const [oldTag, setOldTag] = useState('')
  const [confirming, setConfirming] = useState(false)
  const count = targets.length
  // Each tag on the samples, and whether every one of them carries it or only some do.
  const targetCounts = countTags(targets)
  const targetTags = targetCounts.map(({ tag }) => tag)
  const untag = targetTags.includes(oldTag) ? oldTag : (targetTags[0] ?? '')
  const list = (names: string[]) =>
    new Intl.ListFormat(i18n.language, { type: 'conjunction' }).format(names)

  const start = (kind: NonNullable<typeof busy>) => {
    setBusy(kind)
    setError(null)
    setDone(null)
  }

  /** Puts the samples into free slots, in order, until the slots run out. */
  const addToSlots = async () => {
    start('add')
    let added = 0
    const queue = [...(free ?? [])]
    for (const sample of targets) {
      const slot = queue.shift()
      if (slot === undefined) break
      if (await slotActions.assignSample(slot, sample.id)) added++
    }
    setDone({ kind: 'added', added, left: count - added })
    setBusy(null)
  }

  const exportZip = async () => {
    start('export')
    try {
      const zip = await buildLibraryZip(device.library, targets)
      device.download(zip, libraryZipName(), 'application/zip')
    } catch (failure) {
      setError(toDeviceErrorCode(failure))
    } finally {
      setBusy(null)
    }
  }

  const retag = async (tag: string, on: boolean) => {
    start('tag')
    const changed = await actions.tagSamples(
      targets.map((sample) => sample.id),
      tag,
      on,
    )
    setDone({ kind: on ? 'tagged' : 'untagged', count: changed, tag: tag.trim() })
    if (on) setNewTag('')
    setBusy(null)
  }

  const remove = async () => {
    setConfirming(false)
    start('remove')
    const ids = targets.map((sample) => sample.id)
    if (
      audition.state.playing &&
      ids.some((sampleId) => audition.state.playing === `sample:${sampleId}`)
    ) {
      audition.actions.stop()
    }
    const removed = await actions.removeSamples(ids)
    onRemoved(ids.slice(0, removed))
    setDone({ kind: 'removed', count: removed })
    setBusy(null)
  }

  const names = targets.slice(0, NAMES_SHOWN).map((sample) => sample.name)
  if (count > NAMES_SHOWN) names.push(t('library.bulk.more', { count: count - NAMES_SHOWN }))
  const inSets = targets.filter((sample) => usedIn?.get(sample.id))

  return (
    // Kept mounted with nothing shown, so the toast for removing the last samples shown stays.
    <div hidden={count === 0} className="mt-4 border-t border-border pt-4">
      <p className={sectionLabel} id={`${id}-label`}>
        {ticked ? t('library.bulk.ticked', { count }) : t('library.allShown', { count })}
      </p>
      {error && (
        <Toast tone="error" onDismiss={() => setError(null)}>
          {errorMessage(t, error)}
        </Toast>
      )}
      {done && (
        <Toast onDismiss={() => setDone(null)} autoDismiss>
          {done.kind === 'added' && (
            <>
              {t('library.addedAll', { count: done.added })}{' '}
              {done.left > 0 && t('library.notAdded', { count: done.left })}
            </>
          )}
          {done.kind === 'tagged' && t('library.bulk.tagged', { count: done.count, tag: done.tag })}
          {done.kind === 'untagged' &&
            t('library.bulk.untagged', { count: done.count, tag: done.tag })}
          {done.kind === 'removed' && t('library.bulk.removed', { count: done.count })}
        </Toast>
      )}
      <div role="group" aria-labelledby={`${id}-label`} className="flex flex-col gap-3">
        <div className="flex flex-wrap gap-2">
          {free && (
            <Button
              icon={busy === 'add' ? <DiscIcon turning /> : <ListPlus size={16} aria-hidden />}
              disabled={busy !== null || free.length === 0}
              aria-describedby={free.length === 0 ? `${id}-no-slots` : undefined}
              onClick={() => void addToSlots()}
            >
              {ticked ? t('library.bulk.addToSlots', { count }) : t('library.addAll', { count })}
            </Button>
          )}
          <Button
            icon={busy === 'export' ? <DiscIcon turning /> : <Download size={16} aria-hidden />}
            disabled={busy !== null}
            onClick={() => void exportZip()}
          >
            {busy === 'export' ? t('library.exporting') : t('library.export', { count })}
          </Button>
          <Button
            icon={<Trash2 size={16} aria-hidden />}
            disabled={busy !== null || !ticked}
            aria-describedby={ticked ? undefined : `${id}-tick-hint`}
            onClick={() => setConfirming(true)}
          >
            {t('library.bulk.remove', { count: ticked ? count : 0 })}
          </Button>
        </div>
        {free?.length === 0 && (
          <p id={`${id}-no-slots`} className="text-xs text-muted-foreground">
            {t('library.noFreeSlot')}
          </p>
        )}
        {!ticked && (
          <p id={`${id}-tick-hint`} className="text-xs text-muted-foreground">
            {t('library.bulk.tickHint')}
          </p>
        )}

        <div className="flex flex-wrap items-center gap-2">
          <input
            type="text"
            list={`${id}-known-tags`}
            autoComplete="off"
            aria-label={t('library.bulk.newTag')}
            placeholder={t('library.bulk.newTagPlaceholder')}
            className={`${inputClass} min-w-0 flex-1`}
            value={newTag}
            onChange={(event) => setNewTag(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter' && newTag.trim() && busy === null) void retag(newTag, true)
            }}
          />
          <Button
            icon={<Tag size={14} aria-hidden />}
            disabled={busy !== null || newTag.trim() === ''}
            aria-describedby={newTag.trim() === '' ? `${id}-tag-hint` : undefined}
            onClick={() => void retag(newTag, true)}
          >
            {t('library.bulk.addTag', { count })}
          </Button>
          <span id={`${id}-tag-hint`} hidden>
            {t('library.bulk.tagHint')}
          </span>
          {/* Suggests the tags the library has, matched without case as the field is typed in. */}
          <datalist id={`${id}-known-tags`}>
            {tags.map(({ tag }) => (
              <option key={tag} value={tag}>
                {tag}
              </option>
            ))}
          </datalist>
        </div>

        {ticked && targetCounts.length > 0 && (
          <div>
            <p id={`${id}-shared`} className="mb-1 text-xs text-muted-foreground">
              {t('library.bulk.shared')}
            </p>
            <ul aria-labelledby={`${id}-shared`} className="flex flex-wrap gap-1.5">
              {targetCounts.map(({ tag, count: uses }) => (
                <li
                  key={tag}
                  className={cn(
                    'rounded-sm border border-field-edge bg-background px-2 py-0.5 text-xs',
                    uses === count ? 'text-foreground' : 'border-dashed text-muted-foreground',
                  )}
                >
                  {uses === count ? tag : t('library.bulk.some', { tag })}
                </li>
              ))}
            </ul>
          </div>
        )}

        {targetTags.length > 0 && (
          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label={t('library.bulk.oldTag')}
              className={`${inputClass} min-w-0 flex-1`}
              value={untag}
              onChange={(event) => setOldTag(event.target.value)}
            >
              {targetCounts.map(({ tag, count: uses }) => (
                <option key={tag} value={tag}>
                  {uses === count
                    ? tag
                    : t('library.bulk.someOption', { tag, count: uses, total: count })}
                </option>
              ))}
            </select>
            <Button
              icon={<X size={14} aria-hidden />}
              disabled={busy !== null}
              onClick={() => void retag(untag, false)}
            >
              {t('library.bulk.removeTag', { count })}
            </Button>
          </div>
        )}
      </div>

      <ConfirmDialog
        open={confirming}
        title={t('library.bulk.removeTitle', { count })}
        confirmLabel={t('library.removeShort')}
        closeLabel={t('common.close')}
        onCancel={() => setConfirming(false)}
        onConfirm={() => void remove()}
      >
        <p>{t('library.bulk.removeBody', { count, names: list(names) })}</p>
        {inSets.length > 0 && (
          <p className="mt-2">
            {t('library.bulk.removeInSets', {
              count: inSets.length,
              names: list(inSets.map((sample) => sample.name)),
            })}
          </p>
        )}
      </ConfirmDialog>
    </div>
  )
}
