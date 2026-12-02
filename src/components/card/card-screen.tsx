/** F1: open the SD card, see what's wrong with it, save and back up (docs/v1-spec.md §4). */
import { Archive, History, RefreshCw, Save, X } from 'lucide-react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'

import type { CardController } from '@/hooks/use-card'
import { useWorkspace } from '@/hooks/use-workspace'
import { backupFileName, buildBackupZip } from '@/lib/card/backup-zip'
import { KIT_EMPTY } from '@/lib/card/types'
import { useDevice } from '@/lib/device/device-provider'
import { toDeviceErrorCode, type DeviceErrorCode } from '@/lib/device/errors'
import { errorMessage } from '@/components/messages'
import { Button, Notice, Panel } from '@/components/ui/controls'
import { CardError, OpenCardButton } from './card-gate'
import { IssueList } from './issue-list'

function BackupPanel({ card }: { card: CardController }) {
  const { t, i18n } = useTranslation()
  const device = useDevice()
  const { store, entries, info, label, backup, backupZip } = card.state
  const workspace = useWorkspace(label)
  const [zipping, setZipping] = useState(false)
  const [zipError, setZipError] = useState<DeviceErrorCode | null>(null)
  const time = (at: number) =>
    new Intl.DateTimeFormat(i18n.language, { dateStyle: 'medium', timeStyle: 'short' }).format(at)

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
    <Panel title={t('card.backup.title')} labelledBy="backup-heading">
      <p className="mb-3 text-sm">{t('card.backup.body')}</p>
      <Button
        icon={<Archive size={16} aria-hidden />}
        disabled={zipping}
        onClick={() => void download()}
      >
        {zipping ? t('card.backup.zipping') : t('card.backup.download')}
      </Button>
      {zipError && (
        <Notice tone="error" role="alert" className="mt-3">
          {errorMessage(t, zipError)}
        </Notice>
      )}
      {backupZip && (
        <p className="mt-3 text-sm" role="status">
          {t('card.backup.zipTaken', { file: backupZip.fileName, time: time(backupZip.takenAt) })}
        </p>
      )}
      {backup && (
        <p className="mt-3 text-sm" role="status">
          {t('card.backup.taken', { time: time(backup.takenAt) })}
        </p>
      )}
      {workspace.state.snapshots.length > 0 && (
        <div className="mt-4">
          <h3 className="mb-2 flex items-center gap-2 text-base">
            <History size={16} aria-hidden />
            {t('card.backup.snapshots')}
          </h3>
          <ul className="flex flex-col gap-1 text-sm">
            {workspace.state.snapshots.slice(0, 5).map((snapshot) => (
              <li key={snapshot.takenAt} className="flex items-center justify-between gap-2">
                <span>{time(snapshot.takenAt)}</span>
                <Button variant="quiet" onClick={() => card.actions.restore(snapshot.manifestText)}>
                  {t('card.backup.restore')}
                </Button>
              </li>
            ))}
          </ul>
          <p className="mt-1 text-xs text-muted-foreground">{t('card.backup.restoreHint')}</p>
        </div>
      )}
    </Panel>
  )
}

export function CardScreen({ card }: { card: CardController }) {
  const { t } = useTranslation()
  const { status, label, writable, entries, info, probing, dirty, saving } = card.state

  if (status !== 'ready') {
    return (
      <div className="flex flex-col gap-4">
        <h2 className="sr-only">{t('card.title')}</h2>
        <Panel>
          <CardError card={card} />
          <p className="mb-3">{t('card.intro')}</p>
          <OpenCardButton card={card} />
        </Panel>
      </div>
    )
  }

  const wavs = entries.filter((entry) => entry.kind === 'file' && /\.wav$/i.test(entry.path))
  const keys = info.kit.filter((value) => value !== KIT_EMPTY).length

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="sr-only">{t('card.title')}</h2>
        <div className="flex flex-wrap gap-2">
          <Button
            variant="primary"
            icon={<Save size={16} aria-hidden />}
            disabled={!dirty || saving || !writable}
            onClick={() => void card.actions.save()}
          >
            {saving ? t('card.saving') : t('card.save')}
          </Button>
          <Button
            icon={<RefreshCw size={16} aria-hidden />}
            onClick={() => void card.actions.rescan()}
          >
            {t('card.rescan')}
          </Button>
          <OpenCardButton card={card} variant="secondary" />
          <Button variant="quiet" icon={<X size={16} aria-hidden />} onClick={card.actions.close}>
            {t('card.close')}
          </Button>
        </div>
      </div>
      <CardError card={card} />
      <Panel>
        <dl className="grid grid-cols-2 gap-x-6 gap-y-1 text-sm sm:grid-cols-4">
          <dt className="text-muted-foreground">{t('card.summary.label')}</dt>
          <dd className="font-mono text-heading">{label}</dd>
          <dt className="text-muted-foreground">{t('card.summary.access')}</dt>
          <dd className="text-heading">
            {writable ? t('card.summary.writable') : t('card.summary.readOnly')}
          </dd>
          <dt className="text-muted-foreground">{t('card.summary.wavs')}</dt>
          <dd className="text-heading">{wavs.length}</dd>
          <dt className="text-muted-foreground">{t('card.summary.slots')}</dt>
          <dd className="text-heading">{info.slots.length}</dd>
          <dt className="text-muted-foreground">{t('card.summary.keys')}</dt>
          <dd className="text-heading">{t('card.summary.keysOf', { count: keys })}</dd>
        </dl>
        {probing > 0 && (
          <p role="status" className="mt-2 text-sm text-muted-foreground">
            {t('card.probing', { count: probing })}
          </p>
        )}
      </Panel>
      <Panel title={t('card.issues.title')} labelledBy="issues-heading">
        <IssueList card={card} />
      </Panel>
      <BackupPanel card={card} />
    </div>
  )
}
