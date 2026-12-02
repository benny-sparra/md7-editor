/** F1: open the SD card, see what's wrong with it, save and back up (docs/v1-spec.md §4). */
import { Archive, FolderOpen, History, RefreshCw, X } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'

import type { CardController } from '@/hooks/use-card'
import { useWorkspace } from '@/hooks/use-workspace'
import { KIT_EMPTY } from '@/lib/card/types'
import { useDevice } from '@/lib/device/device-provider'
import { toDeviceErrorCode, type DeviceErrorCode } from '@/lib/device/errors'
import { errorMessage } from '@/components/messages'
import { Button, Notice, Panel } from '@/components/ui/controls'
import { backupFileName, buildBackupZip, downloadBytes } from './backup-zip'
import { IssueList } from './issue-list'

/** Shows the card's last error, saying what the app was doing. */
export function CardError({ card }: { card: CardController }) {
  const { t } = useTranslation()
  const { error } = card.state
  if (!error) return null
  return (
    <Notice tone="error" role="alert" className="mb-4">
      <p>
        {t(`card.errorAction.${error.action}`)} {errorMessage(t, error.code)}
      </p>
      {error.path && <p className="font-mono text-xs break-all">{error.path}</p>}
      <Button variant="quiet" className="mt-1" onClick={card.actions.clearError}>
        {t('common.dismiss')}
      </Button>
    </Notice>
  )
}

/** The open button, which every card-dependent screen shows while no card is open. */
function OpenCardButton({ card }: { card: CardController }) {
  const { t } = useTranslation()
  const device = useDevice()
  const busy = card.state.status === 'opening' || card.state.status === 'loading'
  return (
    <Button
      variant="primary"
      icon={<FolderOpen size={16} aria-hidden />}
      disabled={busy || !device.cardSupport.picker}
      aria-describedby={device.cardSupport.picker ? undefined : 'card-unsupported'}
      onClick={() => void card.actions.open()}
    >
      {busy ? t('card.opening') : device.emulator ? t('card.openDemo') : t('card.open')}
    </Button>
  )
}

/** What a card-dependent screen shows while no card is open. */
export function NeedsCard({ card }: { card: CardController }) {
  const { t } = useTranslation()
  return (
    <Panel>
      <CardError card={card} />
      <p className="mb-3">{t('card.needed')}</p>
      <OpenCardButton card={card} />
    </Panel>
  )
}

function BackupPanel({ card }: { card: CardController }) {
  const { t, i18n } = useTranslation()
  const { store, entries, info, label, backup } = card.state
  const workspace = useWorkspace(label)
  const { refresh } = workspace.actions
  // The first save keeps the old manifest in the browser; list it once it's there.
  const backupAt = backup?.takenAt
  useEffect(() => {
    if (backupAt !== undefined) void refresh()
  }, [backupAt, refresh])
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
      downloadBytes(bytes, backupFileName(label), 'application/zip')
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
  const { status, label, writable, entries, info, probing } = card.state

  if (status !== 'ready') {
    return (
      <div className="flex flex-col gap-4">
        <h2 className="text-xl">{t('card.title')}</h2>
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
        <h2 className="text-xl">{t('card.title')}</h2>
        <div className="flex gap-2">
          <Button
            icon={<RefreshCw size={16} aria-hidden />}
            onClick={() => void card.actions.rescan()}
          >
            {t('card.rescan')}
          </Button>
          <OpenCardButton card={card} />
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
