/**
 * The sets on the open SD card and which one the MD-7 plays (docs/plan/sysex-sync.md §5), with a
 * button on each of the others to make it that one. With no card open, the way to open one.
 * Making a set active writes to the card, so it asks first.
 */
import { Check, FolderOpen, Unplug, Usb } from 'lucide-react'
import { useId, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'

import type { CardController } from '@/hooks/use-card'
import { useDevice } from '@/lib/device/device-provider'
import type { CardSet } from '@/lib/sets/card-sets'
import type { Drift, SetOnCard } from '@/lib/sets/drift'
import type { SetId, SetRecord } from '@/lib/sets/types'
import { Button, Panel } from '@/components/ui/controls'
import { ConfirmDialog } from '@/components/ui/confirm-dialog'

/** The card's standing against this browser's Sets, and what can be done about a difference. */
export interface OnDevice {
  standings: ReadonlyMap<SetId, SetOnCard>
  /** The Set the card plays, when this browser has it. */
  playing: SetRecord | null
  /** Applies that Set to the card again; null while it isn't the selected one, or the card's busy. */
  send: (() => void) | null
  /** Replaces that Set with what the card plays. */
  update: () => Promise<boolean>
  /** Keeps what the card plays as another Set. */
  saveAsNew: () => void
}

const differs = (drift: Drift | undefined) =>
  drift === 'card' || drift === 'here' || drift === 'both'

export function CardSetsPanel({ card, onDevice }: { card: CardController; onDevice: OnDevice }) {
  const { t } = useTranslation()
  const id = useId()
  const device = useDevice()
  const [asking, setAsking] = useState<CardSet | null>(null)
  const [done, setDone] = useState<{ card: string; text: string } | null>(null)
  const [updating, setUpdating] = useState(false)
  // The pressed button goes once what it offered is done, so the message saying so takes its focus.
  const takeFocus = useRef(false)
  const { status, label, writable, busy, cardSets, activeSet, manifestText, matchedSetId } =
    card.state
  const { viaDevice } = card.state

  if (status !== 'ready' || label === null) {
    return (
      <Panel title={t('card.sets.closedTitle')} labelledBy="card-sets-heading">
        <p className="mb-3 text-sm">{t('card.sets.closedBody')}</p>
        <div className="flex flex-wrap gap-2">
          {device.cardSupport.picker && (
            <Button
              icon={<FolderOpen size={16} aria-hidden />}
              disabled={status !== 'closed'}
              onClick={() => void card.actions.open()}
            >
              {t('card.sets.open')}
            </Button>
          )}
          <Button
            icon={<Usb size={16} aria-hidden />}
            disabled={status !== 'closed'}
            onClick={() => void card.actions.openDevice()}
          >
            {t('card.usb.connect')}
          </Button>
        </div>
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
    setDone({ card: label, text: t('card.sets.done', { name: set.name }) })
  }

  const where = viaDevice ? 'device' : 'card'
  const { standings, playing: known, send } = onDevice
  const standing = known ? standings.get(known.id) : undefined
  // Changes made on the card can be taken; ones made only here just need applying.
  const fromCard = standing?.drift === 'card' || standing?.drift === 'both'

  const update = async () => {
    setUpdating(false)
    setDone(null)
    if (!known || !(await onDevice.update())) return
    takeFocus.current = true
    setDone({ card: label, text: t(`card.drift.done.${where}`, { name: known.name }) })
  }

  const activeText = (drift: Drift | undefined) => {
    // Without a Set here to compare with, only what the card itself says.
    if (drift === undefined) {
      return t(activeSet.changed ? 'card.sets.activeChanged' : 'card.sets.active')
    }
    return differs(drift)
      ? t(`card.drift.active.${where}.${drift as 'card' | 'here' | 'both'}`)
      : t('card.sets.active')
  }

  return (
    <Panel title={t('card.sets.title', { card: label })} labelledBy="card-sets-heading">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2 text-sm">
        {viaDevice ? (
          <>
            <p>{t('card.usb.connected')}</p>
            <Button
              icon={<Unplug size={16} aria-hidden />}
              disabled={busy !== null}
              onClick={card.actions.close}
            >
              {t('card.usb.disconnect')}
            </Button>
          </>
        ) : (
          // A card folder is open; the cable is the other way to reach the MD-7's card.
          <Button
            icon={<Usb size={16} aria-hidden />}
            disabled={busy !== null}
            onClick={() => void card.actions.openDevice()}
          >
            {t('card.usb.connect')}
          </Button>
        )}
      </div>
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
                    {activeText(standings.get(set.id)?.drift)}
                  </span>
                )}
                {set.id !== activeSet.id && differs(standings.get(set.id)?.drift) && (
                  <span className="text-xs text-heading">{t('card.drift.other')}</span>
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
      {known && standing && differs(standing.drift) && (
        <div className="mt-3 text-sm">
          <p className="text-heading">
            {t('card.drift.summary', { name: known.name, count: standing.changes })}{' '}
            {t(`card.drift.side.${where}.${standing.drift as 'card' | 'here' | 'both'}`)}
          </p>
          <div className="mt-2 flex flex-wrap gap-2">
            {fromCard && (
              <>
                <Button
                  aria-describedby={busy !== null ? `${id}-blocked` : undefined}
                  disabled={busy !== null}
                  onClick={() => setUpdating(true)}
                >
                  {t('card.drift.update')}
                </Button>
                <Button
                  aria-describedby={busy !== null ? `${id}-blocked` : undefined}
                  disabled={busy !== null}
                  onClick={onDevice.saveAsNew}
                >
                  {t('card.drift.saveAsNew')}
                </Button>
              </>
            )}
            {send && (
              <Button onClick={send}>
                {fromCard ? t(`card.drift.revert.${where}`) : t('card.apply.button')}
              </Button>
            )}
          </div>
        </div>
      )}
      <ConfirmDialog
        open={updating}
        title={t(`card.drift.confirmTitle.${where}`, { name: known?.name ?? '' })}
        confirmLabel={t('card.drift.update')}
        closeLabel={t('common.close')}
        onCancel={() => setUpdating(false)}
        onConfirm={() => void update()}
      >
        <p>{t(`card.drift.confirmBody.${where}`)}</p>
      </ConfirmDialog>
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
        {done?.card === label && done.text}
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
