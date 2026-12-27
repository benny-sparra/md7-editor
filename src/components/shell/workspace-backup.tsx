/**
 * Backing up everything in the browser and restoring it: two buttons in the settings' storage
 * section, and what follows them. That part stays mounted with the header, as pressing either button
 * closes the settings.
 */
import { Download, Upload } from 'lucide-react'
import { useId } from 'react'
import { useTranslation } from 'react-i18next'

import type { BackupController } from '@/hooks/use-backup'
import { useTimeFormat } from '@/components/card/card-backup'
import { errorMessage } from '@/components/messages'
import { Button, Notice } from '@/components/ui/controls'
import { Dialog } from '@/components/ui/dialog'
import { DiscIcon } from '@/components/ui/disc'
import { Toast } from '@/components/ui/toast'

/** The most left-out samples to name in the toast. */
const NAMES_SHOWN = 3

/** The file input lives in `BackupStatus`, which outlasts the settings panel. */
const INPUT_ID = 'workspace-backup-input'

export function BackupButtons({
  backup,
  onStart,
}: {
  backup: BackupController
  /** Runs when either button has begun its work. */
  onStart: () => void
}) {
  const { t } = useTranslation()
  const id = useId()
  const busy = backup.state.busy !== null
  const describedBy = busy ? `${id}-help ${id}-busy` : `${id}-help`
  return (
    <>
      <p id={`${id}-help`} className="text-xs text-muted-foreground">
        {t('workspaceBackup.help')}
      </p>
      <div className="flex flex-wrap gap-2">
        <Button
          icon={<Download size={16} aria-hidden />}
          disabled={busy}
          aria-describedby={describedBy}
          onClick={() => {
            onStart()
            void backup.actions.create()
          }}
        >
          {t('workspaceBackup.create')}
        </Button>
        <Button
          icon={<Upload size={16} aria-hidden />}
          disabled={busy}
          aria-describedby={describedBy}
          onClick={() => {
            onStart()
            document.getElementById(INPUT_ID)?.click()
          }}
        >
          {t('workspaceBackup.restore')}
        </Button>
        {busy && (
          <span id={`${id}-busy`} className="sr-only">
            {t('workspaceBackup.busy')}
          </span>
        )}
      </div>
    </>
  )
}

/** Progress as text. Only the words are announced, not every step of the number. */
function Progress({ label, value }: { label: string; value: number }) {
  const { i18n } = useTranslation()
  return (
    <>
      {label}{' '}
      <span aria-hidden className="tabular-nums">
        {new Intl.NumberFormat(i18n.language, { style: 'percent' }).format(value)}
      </span>
    </>
  )
}

/** The toasts, the file input and the dialog that asks before restoring. */
export function BackupStatus({ backup }: { backup: BackupController }) {
  const { t, i18n } = useTranslation()
  const { state, actions } = backup
  const { busy, progress, created, opened, restored, error } = state
  if (!state.available) return null

  const names = (all: readonly string[]) =>
    new Intl.ListFormat(i18n.language).format(
      all.length > NAMES_SHOWN ? [...all.slice(0, NAMES_SHOWN), '…'] : all,
    )

  return (
    <>
      <input
        id={INPUT_ID}
        type="file"
        accept=".zip,application/zip"
        aria-label={t('workspaceBackup.input')}
        tabIndex={-1}
        hidden
        onChange={(event) => {
          const file = event.target.files?.[0]
          event.target.value = ''
          if (file) void actions.open(file)
        }}
      />
      {busy === 'create' && (
        <Toast icon={<DiscIcon turning />}>
          <Progress label={t('workspaceBackup.creating')} value={progress} />
        </Toast>
      )}
      {busy === 'open' && <Toast icon={<DiscIcon turning />}>{t('workspaceBackup.opening')}</Toast>}
      {created && (
        <Toast
          tone={created.leftOut.length > 0 ? 'warning' : 'info'}
          onDismiss={actions.dismiss}
          autoDismiss={created.leftOut.length === 0}
        >
          {t('workspaceBackup.created', { file: created.name })}
          {created.leftOut.length > 0 &&
            ` ${t('workspaceBackup.leftOut', {
              count: created.leftOut.length,
              names: names(created.leftOut),
            })}`}
        </Toast>
      )}
      {restored && (
        <Toast onDismiss={actions.dismiss} autoDismiss>
          {t('workspaceBackup.restored')}
        </Toast>
      )}
      {error && error.action !== 'restore' && (
        <Toast tone="error" onDismiss={actions.dismiss}>
          {t(
            error.action === 'create'
              ? 'workspaceBackup.createFailed'
              : 'workspaceBackup.openFailed',
          )}{' '}
          {errorMessage(t, error.code)}
        </Toast>
      )}
      {opened && <RestoreDialog backup={backup} opened={opened} />}
    </>
  )
}

/** Says what the backup holds before anything changes, and stays open while it's restored. */
function RestoreDialog({
  backup,
  opened,
}: {
  backup: BackupController
  opened: NonNullable<BackupController['state']['opened']>
}) {
  const { t } = useTranslation()
  const time = useTimeFormat()
  const id = useId()
  const { busy, progress, error } = backup.state
  const restoring = busy === 'restore'
  return (
    <Dialog
      title={t('workspaceBackup.title')}
      initialFocus="close"
      aria-describedby={`${id}-body`}
      dismissible={!restoring}
      onClose={backup.actions.cancel}
      className="w-[min(28rem,calc(100vw-1rem))]"
      footer={
        <div className="flex items-center justify-between gap-3 border-t border-border px-4 py-3">
          {/* Always there, so it keeps its place and its text is announced. */}
          <p role="status" className="text-sm text-heading">
            {restoring && <Progress label={t('workspaceBackup.restoring')} value={progress} />}
          </p>
          <Button
            variant="primary"
            disabled={restoring}
            aria-describedby={restoring ? `${id}-busy` : undefined}
            onClick={() => void backup.actions.restore()}
          >
            {t('workspaceBackup.confirm')}
          </Button>
          {restoring && (
            <span id={`${id}-busy`} className="sr-only">
              {t('workspaceBackup.busy')}
            </span>
          )}
        </div>
      }
    >
      <div className="flex flex-col gap-3 p-4 text-sm">
        <div id={`${id}-body`} className="flex flex-col gap-3">
          <p>{t('workspaceBackup.from', { time: time(opened.createdAt) })}</p>
          <ul className="list-disc pl-5 text-heading">
            <li>{t('workspaceBackup.samples', { count: opened.samples })}</li>
            <li>{t('workspaceBackup.sets', { count: opened.sets })}</li>
            <li>{t('workspaceBackup.patches', { count: opened.patches })}</li>
          </ul>
          <p className="text-muted-foreground">{t('workspaceBackup.adds')}</p>
        </div>
        {error?.action === 'restore' && (
          <Notice tone="error" role="alert">
            {t('workspaceBackup.restoreFailed')} {errorMessage(t, error.code)}
          </Notice>
        )}
      </div>
    </Dialog>
  )
}
