/** The open card's backups: the zip download and the manifests kept in this browser. */
import { Archive, History } from 'lucide-react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'

import type { CardController } from '@/hooks/use-card'
import type { SetController } from '@/hooks/use-set'
import { useWorkspace } from '@/hooks/use-workspace'
import { backupFileName, buildBackupZip } from '@/lib/card/backup-zip'
import { parseLoadInfo } from '@/lib/card/parse'
import { useDevice } from '@/lib/device/device-provider'
import { toDeviceErrorCode, type DeviceErrorCode } from '@/lib/device/errors'
import { errorMessage } from '@/components/messages'
import { Button, Notice } from '@/components/ui/controls'

/** Formats a time in the reader's locale. */
export function useTimeFormat() {
  const { i18n } = useTranslation()
  return (at: number) =>
    new Intl.DateTimeFormat(i18n.language, { dateStyle: 'medium', timeStyle: 'short' }).format(at)
}

export function CardBackup({ card, set }: { card: CardController; set: SetController }) {
  const { t } = useTranslation()
  const device = useDevice()
  const { store, entries, info, label, backup, backupZip } = card.state
  const workspace = useWorkspace(label)
  const [zipping, setZipping] = useState(false)
  const [zipError, setZipError] = useState<DeviceErrorCode | null>(null)
  const time = useTimeFormat()

  const download = async () => {
    if (!store || !label) return
    setZipping(true)
    setZipError(null)
    try {
      const bytes = await buildBackupZip(store, entries, info)
      device.download(bytes, backupFileName(label), 'application/zip')
    } catch (failure) {
      setZipError(toDeviceErrorCode(failure))
    }
    setZipping(false)
  }

  return (
    <div className="flex flex-col items-start gap-3 text-sm">
      <p>{t('card.backup.body')}</p>
      <Button
        icon={<Archive size={16} aria-hidden />}
        disabled={zipping}
        onClick={() => void download()}
      >
        {zipping ? t('card.backup.zipping') : t('card.backup.download')}
      </Button>
      {zipError && (
        <Notice tone="error" role="alert">
          {errorMessage(t, zipError)}
        </Notice>
      )}
      {backupZip && (
        <p>
          {t('card.backup.zipTaken', { file: backupZip.fileName, time: time(backupZip.takenAt) })}
        </p>
      )}
      {backup && <p>{t('card.backup.taken', { time: time(backup.takenAt) })}</p>}
      {workspace.state.snapshots.length > 0 && (
        <div className="w-full">
          <h4 className="mb-2 flex items-center gap-2 text-sm text-heading">
            <History size={14} aria-hidden />
            {t('card.backup.snapshots')}
          </h4>
          <ul className="flex flex-col gap-1">
            {workspace.state.snapshots.slice(0, 5).map((snapshot) => (
              <li key={snapshot.takenAt} className="flex items-center justify-between gap-2">
                <span>{time(snapshot.takenAt)}</span>
                {/* Puts the manifest in the active Set. Paths the Set already binds keep their
                    samples; any it doesn't show as missing until a file is assigned. */}
                <Button
                  variant="quiet"
                  disabled={!set.state.record}
                  aria-describedby="restore-hint"
                  onClick={() => set.actions.edit(() => parseLoadInfo(snapshot.manifestText).info)}
                >
                  {t('card.backup.restore')}
                </Button>
              </li>
            ))}
          </ul>
          <p id="restore-hint" className="mt-1 text-xs text-muted-foreground">
            {t('card.backup.restoreHint')}
          </p>
        </div>
      )}
    </div>
  )
}
