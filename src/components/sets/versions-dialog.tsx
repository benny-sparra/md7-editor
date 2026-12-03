/**
 * The active set's saved versions, newest first, each but the current one restorable. A native
 * modal `<dialog>` opened from the set's menu, so Escape closes it and focus returns to the menu's
 * button. It has no footer: each version carries its own Restore button.
 */
import { Undo2, X } from 'lucide-react'
import { useEffect, useId, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'

import type { SetController } from '@/hooks/use-set'
import type { SetVersion } from '@/lib/sets/types'
import { useTimeFormat } from '@/components/card/card-backup'
import { Button } from '@/components/ui/controls'

export function VersionsDialog({
  name,
  set,
  onClose,
}: {
  name: string
  set: SetController
  onClose: () => void
}) {
  const { t } = useTranslation()
  const id = useId()
  const time = useTimeFormat()
  const dialog = useRef<HTMLDialogElement>(null)
  const [restored, setRestored] = useState<number | null>(null)
  const [busy, setBusy] = useState(false)
  const { versions } = set.state

  useEffect(() => {
    const element = dialog.current
    if (!element || element.open) return
    // jsdom has no showModal. The close button takes the first focus.
    if (element.showModal) element.showModal()
    else element.setAttribute('open', '')
    element.querySelector<HTMLElement>('[data-close]')?.focus()
  }, [])

  const restore = async (version: SetVersion) => {
    setBusy(true)
    setRestored(null)
    if (await set.actions.restore(version)) setRestored(version.savedAt)
    setBusy(false)
  }

  return (
    <dialog
      ref={dialog}
      aria-labelledby={`${id}-title`}
      onClose={onClose}
      className="m-auto w-[min(32rem,calc(100vw-1rem))] rounded-sm border border-black/60 bg-surface p-0 text-foreground shadow-[0_18px_40px_rgb(0_0_0/0.55)] backdrop:bg-black/60"
    >
      <div className="flex items-center gap-2 border-b border-border chrome py-1.5 pr-1.5 pl-4">
        <h2 id={`${id}-title`} className="truncate text-base text-chrome-ink">
          {t('sets.versions.dialogTitle', { name })}
        </h2>
        <Button
          variant="quietOnChrome"
          className="ml-auto px-1.5"
          data-close
          aria-label={t('common.close')}
          icon={<X size={16} aria-hidden />}
          onClick={onClose}
        />
      </div>
      <div className="flex flex-col gap-3 p-4 text-sm">
        <p>{t('sets.versions.body')}</p>
        {restored !== null && (
          <p role="status" className="text-heading">
            {t('sets.versions.restored', { time: time(restored) })}
          </p>
        )}
        {versions.length <= 1 ? (
          <p className="text-muted-foreground">{t('sets.versions.none')}</p>
        ) : (
          <ol
            aria-label={t('sets.versions.list')}
            className="flex max-h-[60vh] flex-col divide-y divide-border overflow-y-auto border border-border"
          >
            {versions.map((version, index) => (
              <li
                key={version.savedAt}
                className="flex items-center justify-between gap-2 bg-background px-3 py-1.5"
              >
                <span>
                  {time(version.savedAt)}
                  <span className="ml-2 text-xs text-muted-foreground">
                    {t('sets.samples', { count: Object.keys(version.files).length })}
                  </span>
                </span>
                {index === 0 ? (
                  <span className="text-xs text-muted-foreground">
                    {t('sets.versions.current')}
                  </span>
                ) : (
                  <Button
                    variant="quiet"
                    icon={<Undo2 size={14} aria-hidden />}
                    aria-label={t('sets.versions.restoreLabel', { time: time(version.savedAt) })}
                    disabled={busy}
                    onClick={() => void restore(version)}
                  >
                    {t('sets.versions.restore')}
                  </Button>
                )}
              </li>
            ))}
          </ol>
        )}
      </div>
    </dialog>
  )
}
