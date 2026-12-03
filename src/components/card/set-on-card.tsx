/**
 * The active set and the SD card (docs/plan/sets-build.md §2). "Apply to card" opens the card if
 * none is open, then compares it with the set in a dialog before anything is written. "Import
 * card" asks for a card and keeps it as a new set. What they're doing and did shows as toasts,
 * and the apply dialog while it's open.
 */
import { CircleCheck } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'

import type { CardController, SetPlan } from '@/hooks/use-card'
import type { SetController } from '@/hooks/use-set'
import { DiscIcon } from '@/components/ui/disc'
import { Toast } from '@/components/ui/toast'
import { ApplyDialog } from './apply-dialog'
import { useTimeFormat } from './card-backup'
import { CardError } from './card-gate'

export function useSetOnCard(
  card: CardController,
  set: SetController,
): {
  /** Opens the card if needed, then the apply dialog; null while the card is busy or no set is. */
  apply: (() => void) | null
  /** Asks for a card and imports it as a new set; null while the card is busy. */
  importCard: (() => void) | null
  status: ReactNode
  dialog: ReactNode
} {
  const { t } = useTranslation()
  const { status: cardStatus, label, writable, busy, progress, backupZip } = card.state
  const time = useTimeFormat()
  const record = set.state.status === 'ready' ? set.state.record : null
  const [applying, setApplying] = useState<SetPlan | null>(null)
  const [done, setDone] = useState<'applied' | 'imported' | null>(null)
  const [skipped, setSkipped] = useState(0)
  // Notices already dismissed, so each shows once per backup and per card.
  const [seenBackup, setSeenBackup] = useState<number | null>(null)
  const [seenReadOnly, setSeenReadOnly] = useState<string | null>(null)

  const openApply = async () => {
    setDone(null)
    if (!record || !(await set.actions.flush())) return
    if (cardStatus !== 'ready' && !(await card.actions.open())) return
    const fresh = await card.actions.plan(record)
    if (fresh) setApplying(fresh)
  }

  const apply = async (options: { removeUnused: boolean }) => {
    if (!applying) return
    const ok = await card.actions.apply(applying, options)
    setApplying(null)
    if (ok) setDone('applied')
  }

  const importCard = async () => {
    setDone(null)
    await set.actions.flush()
    // A card is always asked for: importing is how a card you choose comes in.
    if (!(await card.actions.open())) return
    const imported = await card.actions.importAsSet()
    if (imported) {
      setDone('imported')
      setSkipped(imported.issues.length)
    }
  }

  const free = busy === null && cardStatus !== 'opening' && cardStatus !== 'loading'

  const status = (
    <>
      <CardError card={card} />
      {(cardStatus === 'opening' || cardStatus === 'loading') && (
        <Toast icon={<DiscIcon turning />}>{t('card.opening')}</Toast>
      )}
      {busy === 'importing' && (
        <Toast icon={<DiscIcon turning />}>{t('card.importSet.importing')}</Toast>
      )}
      {done && (
        <Toast
          icon={<CircleCheck size={16} aria-hidden className="text-glow" />}
          onDismiss={() => setDone(null)}
          autoDismiss
        >
          {done === 'applied'
            ? t('card.apply.done', { set: record?.name ?? '' })
            : t('card.importSet.done')}
          {done === 'imported' &&
            skipped > 0 &&
            ` ${t('card.importSet.skipped', { count: skipped })}`}
        </Toast>
      )}
      {backupZip && backupZip.takenAt !== seenBackup && (
        <Toast onDismiss={() => setSeenBackup(backupZip.takenAt)} autoDismiss>
          {t('card.backup.zipTaken', { file: backupZip.fileName, time: time(backupZip.takenAt) })}
        </Toast>
      )}
      {cardStatus === 'ready' && !writable && label !== seenReadOnly && (
        <Toast onDismiss={() => setSeenReadOnly(label)}>{t('card.apply.readOnly')}</Toast>
      )}
    </>
  )

  const dialog = applying && record && label && (
    <ApplyDialog
      plan={applying}
      setName={record.name}
      cardLabel={label}
      applying={busy === 'applying'}
      held={busy !== null && busy !== 'applying'}
      progress={progress}
      onApply={(options) => void apply(options)}
      onCancel={() => setApplying(null)}
    />
  )

  return {
    apply: record && free ? () => void openApply() : null,
    importCard: free ? () => void importCard() : null,
    status,
    dialog,
  }
}
