/**
 * "Make the card match this browser": puts the user's own versions of patches on the card, and takes
 * every other one off it. It asks for the card if none is open, then says what will change in a
 * dialog before anything is written. The card ends up with exactly the edits this browser has, so a
 * patch edited somewhere else goes back to the factory's: the dialog lists those too. Save leaves
 * them alone (`patch-save.tsx`).
 */
import { SaveAll, TriangleAlert } from 'lucide-react'
import { useId, useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'

import type { CardController } from '@/hooks/use-card'
import {
  cardPatchChanges,
  type CardPatchChanges,
  type EditedPatch,
} from '@/lib/patches/card-patches'
import { InsertCardDialog } from '@/components/card/insert-card-dialog'
import { Button, Notice } from '@/components/ui/controls'
import { Dialog } from '@/components/ui/dialog'
import { DiscIcon } from '@/components/ui/disc'
import { Toast } from '@/components/ui/toast'

interface Plan extends CardPatchChanges {
  edited: readonly EditedPatch[]
  /** The card's `patches.txt` is some other file. */
  foreign: boolean
}

function Names({
  label,
  indexes,
  nameOf,
}: {
  label: string
  indexes: readonly number[]
  nameOf: (index: number) => string
}) {
  const { t } = useTranslation()
  const id = useId()
  return (
    <section aria-labelledby={id}>
      <h3 id={id} className="mb-1 text-sm text-heading">
        {label}
      </h3>
      <ul className="flex max-h-40 flex-col divide-y divide-border overflow-y-auto border border-border">
        {indexes.map((index) => (
          <li key={index} className="flex justify-between gap-3 bg-background px-2 py-1">
            <span className="min-w-0 break-words">{nameOf(index)}</span>
            <span className="shrink-0 text-muted-foreground">
              {t('patches.now.number', { number: index })}
            </span>
          </li>
        ))}
      </ul>
    </section>
  )
}

function SaveDialog({
  plan,
  nameOf,
  card,
  onSave,
  onClose,
}: {
  plan: Plan
  nameOf: (index: number) => string
  card: CardController
  onSave: () => void
  onClose: () => void
}) {
  const { t } = useTranslation()
  const id = useId()
  const { label, busy, playsPatches, writable } = card.state
  const { save, same, drop, foreign } = plan
  const saving = busy === 'applying'
  const upToDate = save.length === 0 && drop.length === 0
  const blocked = upToDate ? 'upToDate' : writable ? null : 'readOnly'
  return (
    <Dialog
      title={t('patches.toCard.title', { card: label })}
      initialFocus="close"
      dismissible={!saving}
      aria-busy={saving}
      onClose={onClose}
      className="w-[min(32rem,calc(100vw-1rem))]"
      footer={
        <div className="flex items-center justify-end gap-3 border-t border-border px-4 py-3">
          {/* Always here, so its text arriving moves nothing. */}
          <p role="status" className="text-sm text-muted-foreground">
            {saving && t('patches.toCard.saving')}
          </p>
          <Button
            variant="primary"
            icon={saving ? <DiscIcon turning /> : <SaveAll size={16} aria-hidden />}
            disabled={busy !== null || blocked !== null}
            aria-describedby={blocked ? `${id}-blocked` : undefined}
            onClick={onSave}
          >
            {t('patches.toCard.confirm')}
          </Button>
        </div>
      }
    >
      <div className="flex flex-col gap-4 p-4 text-sm">
        {blocked && <p id={`${id}-blocked`}>{t(`patches.toCard.${blocked}`)}</p>}
        {foreign && !upToDate && (
          <Notice tone="warning" icon={<TriangleAlert size={16} aria-hidden />}>
            {t('patches.toCard.foreign')}
          </Notice>
        )}
        {save.length > 0 && (
          <Names
            label={t('patches.toCard.save')}
            indexes={save.map(({ index }) => index)}
            nameOf={nameOf}
          />
        )}
        {same > 0 && !upToDate && <p>{t('patches.toCard.same', { count: same })}</p>}
        {drop.length > 0 && (
          <>
            <Names label={t('patches.toCard.drop')} indexes={drop} nameOf={nameOf} />
            <p className="text-muted-foreground">{t('patches.toCard.dropHint')}</p>
          </>
        )}
        {playsPatches === false ? (
          <Notice tone="warning" icon={<TriangleAlert size={16} aria-hidden />}>
            {t('patches.toCard.oldFirmware')}
          </Notice>
        ) : (
          <p className="text-muted-foreground">
            {t('patches.toCard.hint')}
            {playsPatches === null && ` ${t('patches.toCard.needsFirmware')}`}
          </p>
        )}
      </div>
    </Dialog>
  )
}

export function useMatchCard({
  card,
  nameOf,
  edited,
  onSaved,
}: {
  card: CardController
  /** What a patch is called here. */
  nameOf: (index: number) => string
  /** The user's versions as they are now. */
  edited: readonly EditedPatch[]
  /** The card now has `edited`, and nothing else. */
  onSaved: (edited: readonly EditedPatch[]) => void
}): { start: () => void; dialogs: ReactNode } {
  const { t } = useTranslation()
  const { status, viaDevice } = card.state
  const [askingCard, setAskingCard] = useState(false)
  const [plan, setPlan] = useState<Plan | null>(null)
  const [saved, setSaved] = useState(false)

  const compare = async (how?: 'folder' | 'usb') => {
    setAskingCard(false)
    setSaved(false)
    if (how && !(await (how === 'usb' ? card.actions.openDevice() : card.actions.open()))) return
    const onCard = await card.actions.readPatches()
    if (!onCard) return
    setPlan({ ...cardPatchChanges(onCard, edited), edited, foreign: onCard.foreign })
  }
  const save = async () => {
    if (!plan) return
    const ok = await card.actions.savePatches(plan.edited)
    setPlan(null)
    if (ok) onSaved(plan.edited)
    setSaved(ok)
  }

  const dialogs = (
    <>
      {askingCard && (
        <InsertCardDialog
          onChoose={() => void compare('folder')}
          onUsb={() => void compare('usb')}
          onClose={() => setAskingCard(false)}
        />
      )}
      {/* The card can go while the dialog is open: the cable comes out. */}
      {plan && status === 'ready' && (
        <SaveDialog
          plan={plan}
          nameOf={nameOf}
          card={card}
          onSave={() => void save()}
          onClose={() => setPlan(null)}
        />
      )}
      {saved && (
        <Toast onDismiss={() => setSaved(false)} autoDismiss>
          {t(viaDevice ? 'patches.toCard.savedUsb' : 'patches.toCard.saved')}
        </Toast>
      )}
    </>
  )
  return {
    start: () => (status === 'ready' ? void compare() : setAskingCard(true)),
    dialogs,
  }
}
