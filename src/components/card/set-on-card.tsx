/**
 * The active set and the SD card (docs/plan/sets-build.md §2). "Apply to card" opens the card if
 * none is open, after saying how to get it to this computer, then compares it with the set in a dialog before anything is written. "Import
 * card" asks for a card and keeps it as a new set. What they're doing and did shows as toasts,
 * and the apply dialog while it's open.
 */
import { useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'

import type { CardController, SetPlan } from '@/hooks/use-card'
import type { SetController } from '@/hooks/use-set'
import { fillEmptyKeys } from '@/lib/card/model'
import { KIT_EMPTY } from '@/lib/card/types'
import type { SetId } from '@/lib/sets/types'
import { DiscIcon } from '@/components/ui/disc'
import { Toast } from '@/components/ui/toast'
import { ApplyDialog } from './apply-dialog'
import { useTimeFormat } from './card-backup'
import { CardError } from './card-gate'
import { InsertCardDialog } from './insert-card-dialog'
import { NextStepsDialog } from './next-steps-dialog'

export function useSetOnCard(
  card: CardController,
  set: SetController,
): {
  /** Opens the card if needed, then the apply dialog; null while the card is busy or no set is. */
  apply: (() => void) | null
  /** Asks for a card and imports it as a new set; null while the card is busy. */
  importCard: (() => void) | null
  /** Replaces a Set with what the open card plays. Resolves whether it did. */
  updateSet: (id: SetId) => Promise<boolean>
  /** Keeps what the open card plays as another Set. */
  saveAsNew: () => void
  status: ReactNode
  dialog: ReactNode
} {
  const { t } = useTranslation()
  const { status: cardStatus, label, writable, busy, progress, backupZip, viaDevice } = card.state
  const time = useTimeFormat()
  const record = set.state.status === 'ready' ? set.state.record : null
  const [applying, setApplying] = useState<SetPlan | null>(null)
  // Apply was asked for with no card open, so first say how to get the card to this computer.
  const [askingCard, setAskingCard] = useState(false)
  const [done, setDone] = useState<'applied' | 'added' | 'imported' | null>(null)
  const [skipped, setSkipped] = useState(0)
  // How many samples the apply dialog's button just put on the pads.
  const [filled, setFilled] = useState(0)
  // Notices already dismissed, so each shows once per backup and per card.
  const [seenBackup, setSeenBackup] = useState<number | null>(null)
  const [seenReadOnly, setSeenReadOnly] = useState<string | null>(null)

  const openApply = async (how: 'folder' | 'usb' = 'folder') => {
    setAskingCard(false)
    setDone(null)
    setFilled(0)
    if (!record || !(await set.actions.flush())) return
    if (cardStatus !== 'ready') {
      const opened = how === 'usb' ? await card.actions.openDevice() : await card.actions.open()
      if (!opened) return
    }
    const fresh = await card.actions.plan(record)
    if (fresh) setApplying(fresh)
  }

  const hasPads = Boolean(record?.info.kit.some((value) => value !== KIT_EMPTY))

  /** Puts the set's samples on the empty pads, then compares the card with it again. */
  const fillPads = async () => {
    if (!record) return
    const slots = record.info.slots.map((item) => item.slot)
    const info = fillEmptyKeys(record.info, slots)
    set.actions.edit(() => info)
    if (!(await set.actions.flush())) return setApplying(null)
    // A plan that can't be redone closes the dialog: the old one would write the empty pads.
    setApplying(await card.actions.plan({ ...record, info }, { activate: applying?.activate }))
    setFilled(info.kit.filter((value) => value !== KIT_EMPTY).length)
  }

  /** Compares the card with the set again, adding it beside the active set or in its place. */
  const chooseActive = async (activate: boolean) => {
    // A second change while the card is being read would be refused, closing the dialog.
    if (!record || busy !== null) return
    setApplying(await card.actions.plan(record, { activate }))
  }

  const apply = async (options: { removeUnused: boolean }) => {
    if (!applying) return
    const ok = await card.actions.apply(applying, options)
    setApplying(null)
    if (ok) setDone(applying.activate ? 'applied' : 'added')
  }

  const importOpenCard = async () => {
    const imported = await card.actions.importAsSet()
    if (imported) {
      setDone('imported')
      setSkipped(imported.issues.length)
    }
  }

  const importCard = async () => {
    setDone(null)
    await set.actions.flush()
    // A card is always asked for: importing is how a card you choose comes in.
    if (await card.actions.open()) await importOpenCard()
  }

  const updateSet = async (id: SetId) => {
    setDone(null)
    // Edits not saved yet go first, so they're in the Set's versions.
    if (!(await set.actions.flush())) return false
    const updated = await card.actions.updateFromCard(id)
    if (updated) setSkipped(updated.issues.length)
    return updated !== null
  }

  const keepCard = async () => {
    setApplying(null)
    await set.actions.flush()
    await importOpenCard()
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
      {done === 'imported' && (
        <Toast onDismiss={() => setDone(null)} autoDismiss>
          {t('card.importSet.done')}
          {skipped > 0 && ` ${t('card.importSet.skipped', { count: skipped })}`}
        </Toast>
      )}
      {done === 'added' && record && (
        <Toast onDismiss={() => setDone(null)} autoDismiss>
          {t('card.apply.added', { set: record.name })}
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

  const dialog = (
    <>
      {askingCard && (
        <InsertCardDialog
          onChoose={() => void openApply()}
          onUsb={() => void openApply('usb')}
          onClose={() => setAskingCard(false)}
        />
      )}
      {applying && record && label && (
        <ApplyDialog
          plan={applying}
          setName={record.name}
          cardLabel={label}
          applying={busy === 'applying'}
          held={busy !== null && busy !== 'applying'}
          viaDevice={viaDevice}
          progress={progress}
          emptyPads={!hasPads && record.info.slots.length > 0}
          filledPads={filled}
          onFillPads={() => void fillPads()}
          onActivateChange={(activate) => void chooseActive(activate)}
          onKeepCard={() => void keepCard()}
          onApply={(options) => void apply(options)}
          onStop={card.actions.cancel}
          onCancel={() => setApplying(null)}
        />
      )}
      {done === 'applied' && record && (
        <NextStepsDialog
          setName={record.name}
          hasPads={hasPads}
          viaDevice={viaDevice}
          onClose={() => setDone(null)}
        />
      )}
    </>
  )

  return {
    apply:
      record && free
        ? () => (cardStatus === 'ready' ? void openApply() : setAskingCard(true))
        : null,
    importCard: free ? () => void importCard() : null,
    updateSet,
    saveAsNew: () => void keepCard(),
    status,
    dialog,
  }
}
