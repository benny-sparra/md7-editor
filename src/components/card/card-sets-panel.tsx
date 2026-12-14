/**
 * The sets on the open SD card and which one the MD-7 plays (docs/plan/sysex-sync.md §5), with a
 * button on each of the others to make it that one. With no card open, the way to open one.
 * Making a set active writes to the card, so it asks first.
 */
import { Check, FolderOpen } from 'lucide-react'
import { useId, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'

import type { CardController } from '@/hooks/use-card'
import { useDevice } from '@/lib/device/device-provider'
import type { CardSet } from '@/lib/sets/card-sets'
import { Button, Panel } from '@/components/ui/controls'
import { ConfirmDialog } from '@/components/ui/confirm-dialog'

export function CardSetsPanel({ card }: { card: CardController }) {
  const { t } = useTranslation()
  const id = useId()
  const device = useDevice()
  const [asking, setAsking] = useState<CardSet | null>(null)
  const [done, setDone] = useState<{ card: string; name: string } | null>(null)
  // The pressed button goes once its set is active, so the message saying so takes its focus.
  const takeFocus = useRef(false)
  const { status, label, writable, busy, cardSets, activeSet, manifestText, matchedSetId } =
    card.state

  if (status !== 'ready' || label === null) {
    if (!device.cardSupport.picker) return null
    return (
      <Panel title={t('card.sets.closedTitle')} labelledBy="card-sets-heading">
        <p className="mb-3 text-sm">{t('card.sets.closedBody')}</p>
        <Button
          icon={<FolderOpen size={16} aria-hidden />}
          disabled={status !== 'closed'}
          onClick={() => void card.actions.open()}
        >
          {t('card.sets.open')}
        </Button>
      </Panel>
    )
  }

  const blocked = !writable
    ? t('card.apply.readOnly')
    : busy !== null
      ? t('errors.card.busy')
      : null
  const playing = cardSets.sets.find((set) => set.id === activeSet.id)

  const activate = async (set: CardSet) => {
    setAsking(null)
    setDone(null)
    if (!(await card.actions.activate(set.id))) return
    takeFocus.current = true
    setDone({ card: label, name: set.name })
  }

  return (
    <Panel title={t('card.sets.title', { card: label })} labelledBy="card-sets-heading">
      {cardSets.sets.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t('card.sets.none')}</p>
      ) : (
        <ul
          aria-label={t('card.sets.list')}
          className="flex flex-col divide-y divide-border border border-border"
        >
          {cardSets.sets.map((set) => (
            <li
              key={set.id}
              className="flex flex-wrap items-center justify-between gap-2 bg-background px-3 py-1.5 text-sm"
            >
              <span className="min-w-0 break-all text-heading">{set.name}</span>
              <span className="flex items-center gap-3">
                <span className="text-xs text-muted-foreground">
                  {t('sets.samples', {
                    count: new Set(set.info.slots.map((slot) => slot.file.toLowerCase())).size,
                  })}
                </span>
                {set.id === activeSet.id && (
                  <span className="flex items-center gap-1 text-xs text-heading">
                    <Check size={14} aria-hidden className="text-glow" />
                    {t(activeSet.changed ? 'card.sets.activeChanged' : 'card.sets.active')}
                  </span>
                )}
                {/* A changed active set has no button: making it active again would undo that. */}
                {set.id !== activeSet.id && (
                  <Button
                    aria-label={t('card.sets.makeActiveLabel', { name: set.name })}
                    aria-describedby={blocked ? `${id}-blocked` : undefined}
                    disabled={blocked !== null}
                    onClick={() => setAsking(set)}
                  >
                    {t('card.sets.makeActive')}
                  </Button>
                )}
              </span>
            </li>
          ))}
        </ul>
      )}
      {blocked && (
        <span id={`${id}-blocked`} className="sr-only">
          {blocked}
        </span>
      )}
      {cardSets.broken.length > 0 && (
        <p className="mt-2 text-sm">{t('card.sets.broken', { count: cardSets.broken.length })}</p>
      )}
      <p
        role="status"
        tabIndex={-1}
        className="mt-2 text-sm empty:hidden"
        ref={(element) => {
          if (!element || !done || !takeFocus.current) return
          takeFocus.current = false
          element.focus()
        }}
      >
        {done?.card === label && t('card.sets.done', { name: done.name })}
      </p>
      <ConfirmDialog
        open={asking !== null}
        title={t('card.sets.confirmTitle', { name: asking?.name ?? '', card: label })}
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
    </Panel>
  )
}
