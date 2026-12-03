/**
 * Says what "New set from card" is about to do before the folder picker opens. A native modal
 * `<dialog>`, so Escape closes it and focus returns to the button. Its footer holds only the
 * action, which takes the first focus so Enter goes on to the picker; nothing it starts changes
 * the card.
 */
import { X } from 'lucide-react'
import { useEffect, useId, useRef } from 'react'
import { useTranslation } from 'react-i18next'

import { Button } from '@/components/ui/controls'

const STEPS = ['pick', 'copy', 'make', 'safe'] as const

export function ImportCardDialog({
  onChoose,
  onClose,
}: {
  onChoose: () => void
  onClose: () => void
}) {
  const { t } = useTranslation()
  const id = useId()
  const dialog = useRef<HTMLDialogElement>(null)

  useEffect(() => {
    const element = dialog.current
    if (!element || element.open) return
    // jsdom has no showModal.
    if (element.showModal) element.showModal()
    else element.setAttribute('open', '')
    element.querySelector<HTMLElement>('[data-action]')?.focus()
  }, [])

  return (
    <dialog
      ref={dialog}
      aria-labelledby={`${id}-title`}
      aria-describedby={`${id}-intro`}
      onClose={onClose}
      className="m-auto w-[min(30rem,calc(100vw-1rem))] rounded-sm border border-black/60 bg-surface p-0 text-foreground shadow-[0_18px_40px_rgb(0_0_0/0.55)] backdrop:bg-black/60"
    >
      <div className="flex items-center gap-2 border-b border-border chrome py-1.5 pr-1.5 pl-4">
        <h2 id={`${id}-title`} className="truncate text-base text-chrome-ink">
          {t('sets.importDialog.title')}
        </h2>
        <Button
          variant="quietOnChrome"
          className="ml-auto px-1.5"
          aria-label={t('common.close')}
          icon={<X size={16} aria-hidden />}
          onClick={onClose}
        />
      </div>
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
        <div className="flex justify-end">
          <Button variant="primary" data-action onClick={onChoose}>
            {t('sets.importDialog.choose')}
          </Button>
        </div>
      </div>
    </dialog>
  )
}
