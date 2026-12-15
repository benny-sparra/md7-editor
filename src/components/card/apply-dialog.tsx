/**
 * "Apply to card": the plan for writing the active Set to the open card, shown before anything is
 * written (docs/plan/sets-build.md §2), then the write's progress. A modal `Dialog`, so
 * Escape cancels and focus returns to the button that opened it; while writing it can't be closed.
 */
import { TriangleAlert, Upload } from 'lucide-react'
import { useId, useState } from 'react'
import { useTranslation } from 'react-i18next'

import type { SetPlan } from '@/hooks/use-card'
import type { ApplyProgress } from '@/lib/sets/apply'
import { formatBytes } from '@/components/format'
import { Button, Notice } from '@/components/ui/controls'
import { Dialog } from '@/components/ui/dialog'
import { DiscIcon } from '@/components/ui/disc'
import { Grille } from '@/components/ui/grille'
import { IssueList } from './issue-list'

const noFixes = () => null

/** Slots in the progress grille, one for each 1/24 of the write. */
const METER_SLOTS = 24

export function ApplyDialog({
  plan,
  setName,
  cardLabel,
  applying,
  held = false,
  viaDevice = false,
  progress,
  emptyPads = false,
  filledPads = 0,
  onFillPads,
  onActivateChange,
  onKeepCard,
  onApply,
  onStop,
  onCancel,
}: {
  plan: SetPlan
  setName: string
  cardLabel: string
  applying: boolean
  /** The card is busy with something else, such as a rescan, so applying must wait. */
  held?: boolean
  /** The card is the MD-7's own, reached over USB: the write can be stopped, and removal waits. */
  viaDevice?: boolean
  progress: ApplyProgress | null
  /** The set has samples but none is on a pad. */
  emptyPads?: boolean
  /** How many samples `onFillPads` just put on the pads. */
  filledPads?: number
  onFillPads?: () => void
  /** For a card playing something else: whether this set takes its place. */
  onActivateChange?: (activate: boolean) => void
  /** Imports the card as a new set instead of applying, so its sounds aren't lost. */
  onKeepCard: () => void
  onApply: (options: { removeUnused: boolean }) => void
  /** Stops a write over USB at its next file. */
  onStop?: () => void
  onCancel: () => void
}) {
  const { t, i18n } = useTranslation()
  const id = useId()
  const [removeUnused, setRemoveUnused] = useState(false)
  const size = (bytes: number) => formatBytes(t, bytes, i18n.language)
  const blocked = plan.unresolved.length > 0

  return (
    // The close button takes the first focus, so Enter never applies. Writing to a folder can't be
    // stopped half way, so there neither the button nor Escape closes the dialog. Over USB they
    // stop the sync at its next file instead.
    <Dialog
      title={t('card.apply.title', { set: setName, card: cardLabel })}
      initialFocus="close"
      dismissible={!applying || (viaDevice && onStop !== undefined)}
      onDismiss={applying ? onStop : undefined}
      aria-busy={applying}
      onClose={() => {
        if (!applying) onCancel()
      }}
      className="w-[min(36rem,calc(100vw-1rem))]"
      footer={
        <div className="flex justify-end gap-2 border-t border-border px-4 py-3">
          <Button
            variant="primary"
            icon={applying ? <DiscIcon turning /> : <Upload size={16} aria-hidden />}
            disabled={applying || held || blocked}
            aria-describedby={blocked ? `${id}-blocked` : undefined}
            onClick={() => onApply({ removeUnused })}
          >
            {t('card.apply.confirm')}
          </Button>
          {blocked && (
            <span id={`${id}-blocked`} className="sr-only">
              {t('card.apply.unresolved')}
            </span>
          )}
        </div>
      }
    >
      <div className="flex flex-col gap-4 p-4 text-sm">
        {plan.drift === 'card-changed' && (
          <Notice tone="warning" icon={<TriangleAlert size={16} aria-hidden />}>
            {t('card.apply.drift')}
          </Notice>
        )}
        {plan.dropped.length > 0 && (
          <Notice tone="warning" icon={<TriangleAlert size={16} aria-hidden />}>
            <p>{t('card.apply.dropped', { count: plan.dropped.length })}</p>
            <p className="mt-2">{t('card.apply.keepHint')}</p>
            <Button className="mt-2" disabled={applying || held} onClick={onKeepCard}>
              {t('card.apply.keep')}
            </Button>
            <ul className="mt-2 font-mono text-xs">
              {plan.dropped.map((path) => (
                <li key={path} className="break-all">
                  {path}
                </li>
              ))}
            </ul>
          </Notice>
        )}
        {emptyPads && (
          <Notice tone="warning" icon={<TriangleAlert size={16} aria-hidden />}>
            <p>{t('card.apply.noPads')}</p>
            <Button className="mt-2" disabled={applying || held} onClick={onFillPads}>
              {t('card.apply.fillPads')}
            </Button>
          </Notice>
        )}
        {/* Takes the focus of the button it replaces. */}
        {filledPads > 0 && (
          <p role="status" tabIndex={-1} ref={(element) => element?.focus()}>
            {t('card.apply.filledPads', { count: filledPads })}
          </p>
        )}
        {blocked && (
          <Notice tone="error">
            <p>{t('card.apply.unresolved')}</p>
            <ul className="mt-1 font-mono text-xs">
              {plan.unresolved.map((path) => (
                <li key={path} className="break-all">
                  {path}
                </li>
              ))}
            </ul>
          </Notice>
        )}

        {plan.optional && (
          <label className="flex items-center gap-2 text-heading">
            <input
              type="checkbox"
              className="size-4 accent-accent"
              checked={plan.activate}
              disabled={applying}
              onChange={(event) => onActivateChange?.(event.target.checked)}
            />
            {t('card.apply.makeActive')}
          </label>
        )}

        <section aria-labelledby={`${id}-writes`}>
          <h3 id={`${id}-writes`} className="mb-1 text-sm text-heading">
            {t('card.apply.writes')}
          </h3>
          {plan.writes.length === 0 ? (
            <p className="text-muted-foreground">{t('card.apply.noWrites')}</p>
          ) : (
            <ul className="flex max-h-40 flex-col divide-y divide-border overflow-y-auto border border-border">
              {plan.writes.map((write) => (
                <li
                  key={write.path}
                  className="flex items-baseline justify-between gap-3 bg-background px-2 py-1"
                >
                  <span className="min-w-0 font-mono text-xs break-all">{write.path}</span>
                  <span className="shrink-0 text-xs text-muted-foreground">
                    {size(write.bytes)}
                  </span>
                </li>
              ))}
            </ul>
          )}
          <p className="mt-2">{t(`card.apply.manifest.${plan.manifest}`)}</p>
          {plan.keep && <p className="mt-1">{t('card.apply.keeps', { name: plan.keep.name })}</p>}
          {plan.removalBlocked && plan.dropped.length > 0 && (
            <p className="mt-1">{t('card.apply.removalBlocked')}</p>
          )}
          <p className="mt-1 text-heading">
            {t('card.apply.total', { size: size(plan.totalBytes) })}
          </p>
          {viaDevice && <p className="mt-1 text-muted-foreground">{t('card.apply.usbHint')}</p>}
        </section>

        {viaDevice && plan.removable.length > 0 && (
          <p className="text-muted-foreground">{t('card.apply.usbNoRemove')}</p>
        )}
        {!viaDevice && plan.removable.length > 0 && (
          <section>
            <label className="flex items-center gap-2 text-heading">
              <input
                type="checkbox"
                className="size-4 accent-accent"
                checked={removeUnused}
                disabled={applying}
                aria-describedby={`${id}-remove-hint`}
                onChange={(event) => setRemoveUnused(event.target.checked)}
              />
              {t('card.apply.removeUnused')}
            </label>
            <p id={`${id}-remove-hint`} className="mt-1 text-xs text-muted-foreground">
              {t('card.apply.removeHint')}
            </p>
            <ul className="mt-1 font-mono text-xs">
              {plan.removable.map((path) => (
                <li key={path} className="break-all">
                  {path}
                </li>
              ))}
            </ul>
          </section>
        )}

        {plan.issues.length > 0 && (
          <section aria-labelledby={`${id}-issues`}>
            <h3 id={`${id}-issues`} className="mb-2 text-sm text-heading">
              {t('card.apply.issues')}
            </h3>
            <IssueList idBase={`${id}-issue`} issues={plan.issues} fixFor={noFixes} none="" />
          </section>
        )}

        {applying && (
          <div className="flex flex-col gap-1">
            <p role="status" className="text-heading">
              {progress
                ? t('card.apply.progress', {
                    done: size(progress.done),
                    total: size(progress.total),
                    path: progress.path,
                  })
                : t('card.apply.starting')}
            </p>
            {/* The write's progress as the MD-7's side grille, filling from the left. */}
            <Grille
              size="md"
              slots={METER_SLOTS}
              lit={Math.floor(
                (METER_SLOTS * (progress?.done ?? 0)) /
                  Math.max(progress?.total ?? plan.totalBytes, 1),
              )}
              className="h-5 w-full justify-between"
            />
            {viaDevice && onStop && (
              <Button className="self-start" onClick={onStop}>
                {t('card.apply.stop')}
              </Button>
            )}
          </div>
        )}
      </div>
    </Dialog>
  )
}
