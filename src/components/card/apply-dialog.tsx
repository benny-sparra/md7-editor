/**
 * "Apply to card": the plan for writing the active Set to the open card, shown before anything is
 * written (docs/plan/sets-build.md §2), then the write's progress. A native modal `<dialog>`, so
 * Escape cancels and focus returns to the button that opened it; while writing it can't be closed.
 */
import { TriangleAlert, Upload, X } from 'lucide-react'
import { useEffect, useId, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'

import type { SetPlan } from '@/hooks/use-card'
import type { ApplyProgress } from '@/lib/sets/apply'
import { formatBytes } from '@/components/format'
import { Button, Notice } from '@/components/ui/controls'
import { DiscIcon } from '@/components/ui/disc'
import { IssueList } from './issue-list'

const noFixes = () => null

export function ApplyDialog({
  plan,
  setName,
  cardLabel,
  applying,
  held = false,
  progress,
  onApply,
  onCancel,
}: {
  plan: SetPlan
  setName: string
  cardLabel: string
  applying: boolean
  /** The card is busy with something else, such as a rescan, so applying must wait. */
  held?: boolean
  progress: ApplyProgress | null
  onApply: (options: { removeUnused: boolean }) => void
  onCancel: () => void
}) {
  const { t, i18n } = useTranslation()
  const id = useId()
  const dialog = useRef<HTMLDialogElement>(null)
  const [removeUnused, setRemoveUnused] = useState(false)
  const size = (bytes: number) => formatBytes(t, bytes, i18n.language)
  const blocked = plan.unresolved.length > 0

  useEffect(() => {
    const element = dialog.current
    if (!element || element.open) return
    // jsdom has no showModal. The close button takes the first focus, so Enter never applies.
    if (element.showModal) element.showModal()
    else element.setAttribute('open', '')
    element.querySelector<HTMLElement>('[data-cancel]')?.focus()
  }, [])

  return (
    <dialog
      ref={dialog}
      aria-labelledby={`${id}-title`}
      aria-busy={applying}
      onCancel={(event) => {
        // Escape can't stop a write half way.
        if (applying) event.preventDefault()
      }}
      onClose={() => {
        if (!applying) onCancel()
      }}
      className="m-auto w-[min(36rem,calc(100vw-1rem))] rounded-sm border border-black/60 bg-surface p-0 text-foreground shadow-[0_18px_40px_rgb(0_0_0/0.55)] backdrop:bg-black/60"
    >
      <div className="flex items-center gap-2 border-b border-border chrome py-1.5 pr-1.5 pl-4">
        <h2 id={`${id}-title`} className="truncate text-base text-chrome-ink">
          {t('card.apply.title', { set: setName, card: cardLabel })}
        </h2>
        <Button
          data-cancel
          variant="quietOnChrome"
          className="ml-auto px-1.5"
          aria-label={t('common.close')}
          icon={<X size={16} aria-hidden />}
          disabled={applying}
          onClick={onCancel}
        />
      </div>
      <div className="flex max-h-[70vh] flex-col gap-4 overflow-y-auto p-4 text-sm">
        {plan.drift === 'card-changed' && (
          <Notice tone="warning" icon={<TriangleAlert size={16} aria-hidden />}>
            {t('card.apply.drift')}
          </Notice>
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
                    {t(`card.apply.reason.${write.reason}`)}, {size(write.bytes)}
                  </span>
                </li>
              ))}
            </ul>
          )}
          <p className="mt-2">{t(`card.apply.manifest.${plan.manifest}`)}</p>
          <p className="mt-1 text-heading">
            {t('card.apply.total', { size: size(plan.totalBytes) })}
          </p>
        </section>

        {plan.removable.length > 0 && (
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
            <progress
              aria-hidden
              className="h-1.5 w-full accent-accent"
              value={progress?.done ?? 0}
              max={Math.max(progress?.total ?? plan.totalBytes, 1)}
            />
          </div>
        )}
      </div>
      <div className="flex justify-end gap-2 px-4 pb-4">
        <Button disabled={applying} onClick={onCancel}>
          {t('common.cancel')}
        </Button>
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
    </dialog>
  )
}
