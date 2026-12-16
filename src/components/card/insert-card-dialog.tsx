/**
 * Says how to get the MD-7's card to this computer before the folder picker opens, for someone who
 * hasn't done it before. A modal `Dialog` whose action takes the first focus, so Enter goes on to
 * the picker.
 */
import { Usb } from 'lucide-react'
import { useRef } from 'react'
import { useTranslation } from 'react-i18next'

import { Button } from '@/components/ui/controls'
import { Dialog } from '@/components/ui/dialog'

const STEPS = ['off', 'reader', 'pick'] as const

export function InsertCardDialog({
  onChoose,
  onUsb,
  onClose,
}: {
  onChoose: () => void
  /** Sends over the USB cable instead. */
  onUsb: () => void
  onClose: () => void
}) {
  const { t } = useTranslation()
  const action = useRef<HTMLButtonElement>(null)

  return (
    <Dialog
      title={t('card.insert.title')}
      initialFocus={action}
      onClose={onClose}
      className="w-[min(30rem,calc(100vw-1rem))]"
      footer={
        <div className="flex justify-end gap-2 border-t border-border px-4 py-3">
          <Button icon={<Usb size={16} aria-hidden />} onClick={onUsb}>
            {t('card.insert.usb')}
          </Button>
          <Button ref={action} variant="primary" onClick={onChoose}>
            {t('card.insert.choose')}
          </Button>
        </div>
      }
    >
      <div className="flex flex-col gap-3 p-4 text-sm">
        <ol aria-label={t('card.insert.steps')} className="flex list-decimal flex-col gap-2 pl-5">
          {STEPS.map((step) => (
            <li key={step}>{t(`card.insert.${step}`)}</li>
          ))}
        </ol>
        <p className="text-muted-foreground">{t('card.insert.safe')}</p>
        <p className="text-muted-foreground">{t('card.insert.usbHint')}</p>
      </div>
    </Dialog>
  )
}
