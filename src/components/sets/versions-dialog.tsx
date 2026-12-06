/**
 * The active set's saved versions, newest first, each but the current one restorable. A modal
 * `Dialog` opened from the set's menu, so Escape closes it and focus returns to the menu's
 * button. It has no footer: each version carries its own Restore button.
 */
import { Undo2 } from 'lucide-react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'

import type { SetController } from '@/hooks/use-set'
import type { SetVersion } from '@/lib/sets/types'
import { useTimeFormat } from '@/components/card/card-backup'
import { Button } from '@/components/ui/controls'
import { Dialog } from '@/components/ui/dialog'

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
  const time = useTimeFormat()
  const [restored, setRestored] = useState<number | null>(null)
  const [busy, setBusy] = useState(false)
  const { versions } = set.state

  const restore = async (version: SetVersion) => {
    setBusy(true)
    setRestored(null)
    if (await set.actions.restore(version)) setRestored(version.savedAt)
    setBusy(false)
  }

  return (
    <Dialog
      title={t('sets.versions.dialogTitle', { name })}
      initialFocus="close"
      onClose={onClose}
      className="w-[min(32rem,calc(100vw-1rem))]"
    >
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
    </Dialog>
  )
}
