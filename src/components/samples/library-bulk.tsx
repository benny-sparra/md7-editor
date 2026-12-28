/**
 * The head of the Library list: one row of a fixed height, so ticking never moves the list. With
 * nothing ticked it shows how many samples are listed; with some ticked, how many, then a toolbar
 * of what can be done to just those (put them in free slots, export them, tag or untag them, set
 * their role, or remove them after asking) and a button to untick them all. Where the row is too
 * narrow for the toolbar, the toolbar scrolls sideways rather than wrapping.
 */
import { Download, ListPlus, Shapes, Trash2, X } from 'lucide-react'
import { useId, useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'

import type { ImportActions } from '@/hooks/use-import'
import type { SlotsActions } from '@/hooks/use-slots'
import { useDevice } from '@/lib/device/device-provider'
import { toDeviceErrorCode, type DeviceErrorCode } from '@/lib/device/errors'
import type { TagCount } from '@/lib/workspace/tags'
import { SAMPLE_ROLES, type LibrarySample, type SampleRole } from '@/lib/workspace/types'
import { buildLibraryZip, libraryZipName } from '@/lib/workspace/sample-bundle'
import { errorMessage } from '@/components/messages'
import { ConfirmDialog } from '@/components/ui/confirm-dialog'
import { Button } from '@/components/ui/controls'
import { DiscIcon } from '@/components/ui/disc'
import { IconButton } from '@/components/ui/icon-button'
import { RowMenu } from '@/components/ui/row-menu'
import { Toast } from '@/components/ui/toast'
import { useRoving } from '@/components/ui/use-roving'
import { cn } from '@/lib/utils'
import { TagsPopover } from './tags-popover'
import type { AuditionController } from './types'

/** How many names the remove dialog lists before saying how many more. */
const NAMES_SHOWN = 6

interface LibraryBulkProps {
  /** The ticked samples shown. */
  targets: readonly LibrarySample[]
  /** How many samples are listed. */
  shown: number
  /** Every tag in the library, offered in the Tags popover. */
  tags: readonly TagCount[]
  actions: ImportActions
  /** Free slots, or null when no card is open. */
  free: number[] | null
  slotActions: SlotsActions
  audition: AuditionController
  usedIn?: ReadonlyMap<string, number>
  /** Called with the ids to untick: those removed, or every one for Untick all. */
  onUntick: (ids: string[]) => void
  /** The tick-all box, before the rest of the head. */
  leading: ReactNode
  /** The list's own menu, after the rest of the head. */
  trailing?: ReactNode
}

type Done =
  | { kind: 'added'; added: number; left: number }
  | { kind: 'role'; count: number; role: SampleRole | null }
  | { kind: 'suggested'; count: number }
  | { kind: 'removed'; count: number }

export function LibraryBulk({
  targets,
  shown,
  tags,
  actions,
  free,
  slotActions,
  audition,
  usedIn,
  onUntick,
  leading,
  trailing,
}: LibraryBulkProps) {
  const { t, i18n } = useTranslation()
  const device = useDevice()
  const id = useId()
  const [busy, setBusy] = useState<'export' | 'add' | 'role' | 'remove' | null>(null)
  const [error, setError] = useState<DeviceErrorCode | null>(null)
  const [done, setDone] = useState<Done | null>(null)
  const [confirming, setConfirming] = useState(false)
  const count = targets.length
  const noSlots = free?.length === 0
  const { itemProps, onKeyDown } = useRoving(free ? 5 : 4)
  const list = (names: string[]) =>
    new Intl.ListFormat(i18n.language, { type: 'conjunction' }).format(names)

  const start = (kind: NonNullable<typeof busy>) => {
    setBusy(kind)
    setError(null)
    setDone(null)
  }

  /** Puts the samples into free slots, in order, until the slots run out. */
  const addToSlots = async () => {
    if (busy || noSlots) return
    start('add')
    let added = 0
    const queue = [...(free ?? [])]
    await slotActions.asOneStep(async () => {
      for (const sample of targets) {
        const slot = queue.shift()
        if (slot === undefined) break
        if (await slotActions.assignSample(slot, sample.id)) added++
      }
    })
    setDone({ kind: 'added', added, left: count - added })
    setBusy(null)
  }

  const exportZip = async () => {
    if (busy) return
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

  const setRole = async (role: SampleRole | null) => {
    if (busy) return
    start('role')
    const ids = targets.map((sample) => sample.id)
    setDone({ kind: 'role', count: await actions.setRole(ids, role), role })
    setBusy(null)
  }

  const applySuggested = async () => {
    if (busy) return
    start('role')
    const ids = targets.map((sample) => sample.id)
    setDone({ kind: 'suggested', count: await actions.acceptSuggestedRoles(ids) })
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
    onUntick(ids.slice(0, removed))
    setDone({ kind: 'removed', count: removed })
    setBusy(null)
  }

  const names = targets.slice(0, NAMES_SHOWN).map((sample) => sample.name)
  if (count > NAMES_SHOWN) names.push(t('library.bulk.more', { count: count - NAMES_SHOWN }))
  const inSets = targets.filter((sample) => usedIn?.get(sample.id))
  // The toolbar's controls, in order, for the roving tab stop.
  let item = 0

  return (
    <div className="mb-1">
      <div className={cn('flex h-10 items-center gap-2 rounded-sm px-1', count > 0 && 'bg-raised')}>
        {leading}
        <span
          className={cn(
            'whitespace-nowrap',
            count > 0 ? 'shrink-0 text-sm text-heading' : 'flex-1 text-xs text-muted-foreground',
          )}
        >
          {count > 0
            ? t('library.tickedCount', { count })
            : t('library.shownCount', { count: shown })}
        </span>
        {count > 0 && (
          <>
            {/* Padded, so a focus ring isn't cut off by the sideways scroll. */}
            <div className="flex min-w-0 flex-1 overflow-x-auto p-1">
              <div
                role="toolbar"
                tabIndex={-1}
                aria-label={t('library.bulk.toolbar', { count })}
                onKeyDown={onKeyDown}
                className="ml-auto flex shrink-0 items-center gap-1.5 whitespace-nowrap"
              >
                {free && (
                  <Button
                    icon={
                      busy === 'add' ? <DiscIcon turning /> : <ListPlus size={14} aria-hidden />
                    }
                    aria-disabled={noSlots || undefined}
                    aria-describedby={noSlots ? `${id}-no-slots` : undefined}
                    className={cn(noSlots && 'opacity-50')}
                    onClick={() => void addToSlots()}
                    {...itemProps(item++)}
                  >
                    {t('library.bulk.addToSlots')}
                  </Button>
                )}
                <Button
                  icon={
                    busy === 'export' ? <DiscIcon turning /> : <Download size={14} aria-hidden />
                  }
                  onClick={() => void exportZip()}
                  {...itemProps(item++)}
                >
                  {busy === 'export' ? t('library.exporting') : t('library.export')}
                </Button>
                <TagsPopover
                  targets={targets}
                  tags={tags}
                  busy={busy !== null}
                  onTag={(tag, on) =>
                    actions.tagSamples(
                      targets.map((sample) => sample.id),
                      tag,
                      on,
                    )
                  }
                  label={t('library.bulk.tagsTitle', { count })}
                  triggerProps={itemProps(item++)}
                />
                <RowMenu
                  label={t('library.bulk.roleFor', { count })}
                  text={t('library.bulk.role')}
                  icon={busy === 'role' ? <DiscIcon turning /> : <Shapes size={14} aria-hidden />}
                  variant="secondary"
                  className=""
                  triggerProps={itemProps(item++)}
                  items={[
                    {
                      label: t('library.bulk.suggestedRoles'),
                      onSelect: () => void applySuggested(),
                    },
                    { label: t('library.bulk.clearRole'), onSelect: () => void setRole(null) },
                    ...SAMPLE_ROLES.map((role) => ({
                      label: t(`roles.${role}`),
                      onSelect: () => void setRole(role),
                    })),
                  ]}
                />
                <Button
                  icon={<Trash2 size={14} aria-hidden />}
                  onClick={() => {
                    if (!busy) setConfirming(true)
                  }}
                  {...itemProps(item++)}
                >
                  {t('library.bulk.remove')}
                </Button>
                <span id={`${id}-no-slots`} hidden>
                  {t('library.noFreeSlot')}
                </span>
              </div>
            </div>
            <IconButton
              variant="quiet"
              size="icon"
              label={t('library.bulk.untickAll')}
              icon={<X size={14} aria-hidden />}
              onClick={() => onUntick(targets.map((sample) => sample.id))}
            />
          </>
        )}
        {trailing}
      </div>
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
          {done.kind === 'role' &&
            (done.role
              ? t('library.bulk.roleSet', { count: done.count, role: t(`roles.${done.role}`) })
              : t('library.bulk.roleCleared', { count: done.count }))}
          {done.kind === 'suggested' && t('library.bulk.suggested', { count: done.count })}
          {done.kind === 'removed' && t('library.bulk.removed', { count: done.count })}
        </Toast>
      )}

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
