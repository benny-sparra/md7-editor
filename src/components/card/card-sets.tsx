/**
 * What Home's items can do with the sets on the open card (docs/plan/sysex-sync.md §5): make
 * another one the set the MD-7 plays, or take what it plays back into this browser's copy. Both
 * replace something, so each asks first; what was done shows as a toast.
 */
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'

import type { CardController } from '@/hooks/use-card'
import type { CardSet } from '@/lib/sets/card-sets'
import type { SetId, SetRecord } from '@/lib/sets/types'
import { ConfirmDialog } from '@/components/ui/confirm-dialog'
import { Toast } from '@/components/ui/toast'

export interface CardSetActions {
  /** Why nothing can be written to the card now, in words. */
  blocked: string | null
  /** Asks, then makes this the set the card plays. */
  makeActive: (set: CardSet) => void
  /** Asks, then replaces this Set with what the card plays. */
  update: (set: SetRecord) => void
  /** The questions and the toast. */
  ui: ReactNode
}

export function useCardSets(
  card: CardController,
  {
    updateSet,
    focusSet,
  }: {
    updateSet: (id: SetId) => Promise<boolean>
    /** Moves focus to a set's item, as the button pressed goes once what it offered is done. */
    focusSet: (id: string) => void
  },
): CardSetActions {
  const { t } = useTranslation()
  const [asking, setAsking] = useState<CardSet | null>(null)
  const [updating, setUpdating] = useState<SetRecord | null>(null)
  const [done, setDone] = useState<{ id: string; text: string } | null>(null)
  const { status, label, writable, busy, cardSets, activeSet, manifestText, matchedSetId } =
    card.state
  // Pulling the cable out takes the question with it.
  const open = status === 'ready'
  const where = card.state.viaDevice ? 'device' : 'card'
  const playing = cardSets.sets.find((set) => set.id === activeSet.id)

  // The latest one, so focus moves only when something has just been done, not on each render.
  const focus = useRef(focusSet)
  focus.current = focusSet
  useEffect(() => {
    if (done) focus.current(done.id)
  }, [done])

  const activate = async (set: CardSet) => {
    setAsking(null)
    setDone(null)
    if (!(await card.actions.activate(set.id))) return
    setDone({ id: set.id, text: t('card.sets.done', { name: set.name }) })
  }

  const update = async (set: SetRecord) => {
    setUpdating(null)
    setDone(null)
    if (!(await updateSet(set.id))) return
    setDone({ id: set.id, text: t(`card.drift.done.${where}`, { name: set.name }) })
  }

  return {
    blocked: !writable ? t('card.apply.readOnly') : busy !== null ? t('errors.card.busy') : null,
    makeActive: setAsking,
    update: setUpdating,
    ui: (
      <>
        {done && (
          <Toast onDismiss={() => setDone(null)} autoDismiss>
            {done.text}
          </Toast>
        )}
        <ConfirmDialog
          open={asking !== null && open}
          title={t('card.sets.confirmTitle', { name: asking?.name ?? '', card: label ?? '' })}
          confirmLabel={t('card.sets.confirm')}
          closeLabel={t('common.close')}
          onCancel={() => setAsking(null)}
          onConfirm={() => asking && void activate(asking)}
        >
          <p>{t('card.sets.confirmBody')}</p>
          {playing && activeSet.changed && (
            <p className="mt-2">{t('card.sets.confirmKept', { name: playing.name })}</p>
          )}
          {activeSet.id === null && matchedSetId === null && manifestText !== null && (
            <p className="mt-2">{t('card.sets.confirmLost')}</p>
          )}
        </ConfirmDialog>
        <ConfirmDialog
          open={updating !== null && open}
          title={t(`card.drift.confirmTitle.${where}`, { name: updating?.name ?? '' })}
          confirmLabel={t('card.drift.update')}
          closeLabel={t('common.close')}
          onCancel={() => setUpdating(null)}
          onConfirm={() => updating && void update(updating)}
        >
          <p>{t(`card.drift.confirmBody.${where}`)}</p>
        </ConfirmDialog>
      </>
    ),
  }
}
