/**
 * The open card and the active set (docs/plan/sets-build.md §2), as menu items for the SD card:
 * "Apply to card", which compares the card with the set in a dialog before anything is written,
 * and, for a card none of the user's sets matches, "Import as new set". What they did shows as a
 * status line beside the card, and the apply dialog when it's open.
 */
import { CircleCheck } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'

import type { CardController, SetPlan } from '@/hooks/use-card'
import type { SetController } from '@/hooks/use-set'
import type { RowMenuItem } from '@/components/ui/row-menu'
import { ApplyDialog } from './apply-dialog'

export function useSetOnCard(
  card: CardController,
  set: SetController,
): { items: RowMenuItem[]; status: ReactNode; dialog: ReactNode } {
  const { t } = useTranslation()
  const { label, writable, busy, progress, matchedSetId } = card.state
  const record = set.state.status === 'ready' ? set.state.record : null
  const [applying, setApplying] = useState<SetPlan | null>(null)
  const [done, setDone] = useState<'applied' | 'imported' | null>(null)
  const [skipped, setSkipped] = useState(0)

  const openApply = async () => {
    setDone(null)
    if (!record || !(await set.actions.flush())) return
    const fresh = await card.actions.plan(record)
    if (fresh) setApplying(fresh)
  }

  const apply = async (options: { removeUnused: boolean }) => {
    if (!applying) return
    const ok = await card.actions.apply(applying, options)
    setApplying(null)
    if (ok) setDone('applied')
  }

  const importSet = async () => {
    setDone(null)
    await set.actions.flush()
    const imported = await card.actions.importAsSet()
    if (imported) {
      setDone('imported')
      setSkipped(imported.issues.length)
    }
  }

  const free = busy === null
  const items: RowMenuItem[] = [
    ...(record && writable && free
      ? [{ label: t('card.apply.button'), onSelect: () => void openApply() }]
      : []),
    ...(matchedSetId === null && free
      ? [{ label: t('card.importSet.button'), onSelect: () => void importSet() }]
      : []),
  ]

  const status = (
    <>
      {busy === 'importing' && (
        <p role="status" className="text-sm text-muted-foreground">
          {t('card.importSet.importing')}
        </p>
      )}
      {done && (
        <p role="status" className="flex items-center gap-2 text-sm text-heading">
          <CircleCheck size={16} aria-hidden className="shrink-0 text-glow" />
          {done === 'applied'
            ? t('card.apply.done', { set: record?.name ?? '' })
            : t('card.importSet.done')}
          {done === 'imported' &&
            skipped > 0 &&
            ` ${t('card.importSet.skipped', { count: skipped })}`}
        </p>
      )}
      {!writable && record && (
        <p className="text-sm text-muted-foreground">{t('card.apply.readOnly')}</p>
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

  return { items, status, dialog }
}
