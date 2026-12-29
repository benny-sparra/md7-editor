/**
 * Says when a newer version of the editor is ready, as a toast, so nothing on the page moves. The
 * page only reloads when asked to. Once dismissed it stays away until the page is next loaded; the
 * editor settings still offer the new version.
 *
 * When another tab has upgraded the database, this one can't save any more, so that is a dialog. It
 * can be closed, to let a copy to a card finish, and an error toast then stays in its place.
 */
import { RotateCw } from 'lucide-react'
import { useId, useState, useSyncExternalStore } from 'react'
import { useTranslation } from 'react-i18next'

import { useOffline } from '@/hooks/use-offline'
import type { SetActions } from '@/hooks/use-set'
import { databaseOutdated } from '@/lib/workspace/db'
import { Button } from '@/components/ui/controls'
import { Dialog } from '@/components/ui/dialog'
import { Toast } from '@/components/ui/toast'

export function LoadUpdateButton({ load }: { load: () => Promise<void> }) {
  const { t } = useTranslation()
  return (
    <Button icon={<RotateCw size={16} aria-hidden />} onClick={() => void load()}>
      {t('app.update.load')}
    </Button>
  )
}

function OutdatedTab({ reload }: { reload: () => void }) {
  const { t } = useTranslation()
  const id = useId()
  const [closed, setClosed] = useState(false)
  if (closed) {
    return (
      <Toast tone="error">
        <p className="font-medium text-heading">{t('app.update.outdatedTitle')}</p>
        <p>{t('app.update.outdatedBody')}</p>
        <Button className="mt-2" icon={<RotateCw size={16} aria-hidden />} onClick={reload}>
          {t('app.failed.reload')}
        </Button>
      </Toast>
    )
  }
  return (
    <Dialog
      title={t('app.update.outdatedTitle')}
      initialFocus="close"
      aria-describedby={`${id}-body`}
      onClose={() => setClosed(true)}
      className="w-[min(28rem,calc(100vw-1rem))]"
      footer={
        <div className="flex justify-end border-t border-border px-4 py-3">
          <Button variant="primary" onClick={reload}>
            {t('app.failed.reload')}
          </Button>
        </div>
      }
    >
      <p id={`${id}-body`} className="p-4 text-sm">
        {t('app.update.outdatedBody')}
      </p>
    </Dialog>
  )
}

/** `reload` is for tests. */
export function UpdateNotice({
  flush,
  reload = () => window.location.reload(),
}: {
  flush: SetActions['flush']
  reload?: () => void
}) {
  const { t } = useTranslation()
  const { update, load } = useOffline(flush)
  const outdated = useSyncExternalStore(
    databaseOutdated.subscribe,
    databaseOutdated.get,
    databaseOutdated.get,
  )
  const [dismissed, setDismissed] = useState(false)
  if (outdated) return <OutdatedTab reload={reload} />
  if (update === 'none' || dismissed) return null
  return (
    <Toast onDismiss={() => setDismissed(true)}>
      <p className="font-medium text-heading">{t('app.update.ready')}</p>
      <p className="mb-2">{t('app.update.body')}</p>
      <LoadUpdateButton load={load} />
    </Toast>
  )
}
