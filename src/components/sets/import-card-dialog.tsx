/**
 * Says what "New set from card" is about to do before the folder picker opens. A modal `Dialog`,
 * so Escape closes it and focus returns to the button. Its footer holds only the
 * action, which takes the first focus so Enter goes on to the picker; nothing it starts changes
 * the card.
 */
import { useId, useRef } from 'react'
import { useTranslation } from 'react-i18next'

import { Button } from '@/components/ui/controls'
import { Dialog } from '@/components/ui/dialog'

const STEPS = ['reader', 'pick', 'copy', 'make', 'safe'] as const

export function ImportCardDialog({
  onChoose,
  onClose,
}: {
  onChoose: () => void
  onClose: () => void
}) {
  const { t } = useTranslation()
  const id = useId()
  const action = useRef<HTMLButtonElement>(null)

  return (
    <Dialog
      title={t('sets.importDialog.title')}
      initialFocus={action}
      aria-describedby={`${id}-intro`}
      onClose={onClose}
      className="w-[min(30rem,calc(100vw-1rem))]"
      footer={
        <div className="flex justify-end border-t border-border px-4 py-3">
          <Button ref={action} variant="primary" onClick={onChoose}>
            {t('sets.importDialog.choose')}
          </Button>
        </div>
      }
    >
      <div className="flex flex-col gap-4 p-4 text-sm">
        <p id={`${id}-intro`}>{t('sets.importDialog.intro')}</p>
        <ol aria-label={t('sets.importDialog.steps')} className="flex flex-col gap-2">
          {STEPS.map((step, index) => (
            <li key={step} className="flex gap-3">
              <span aria-hidden className="font-display text-accent tabular-nums">
                {String(index + 1).padStart(2, '0')}
              </span>
              <span>{t(`sets.importDialog.${step}`)}</span>
            </li>
          ))}
        </ol>
      </div>
    </Dialog>
  )
}
