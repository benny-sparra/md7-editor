/**
 * Asks for a Set's name, to make, rename or duplicate one. A native modal `<dialog>`, so Escape
 * cancels and focus returns to the button that opened it. The name field takes focus with its text
 * selected, and Enter saves.
 */
import { X } from 'lucide-react'
import { useEffect, useId, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { Button, inputClass, labelClass } from '@/components/ui/controls'

export function NameDialog({
  title,
  initial,
  onSave,
  onCancel,
}: {
  title: string
  initial: string
  onSave: (name: string) => void
  onCancel: () => void
}) {
  const { t } = useTranslation()
  const id = useId()
  const dialog = useRef<HTMLDialogElement>(null)
  const field = useRef<HTMLInputElement>(null)
  const [name, setName] = useState(initial)
  const trimmed = name.trim()

  useEffect(() => {
    const element = dialog.current
    if (!element || element.open) return
    // jsdom has no showModal.
    if (element.showModal) element.showModal()
    else element.setAttribute('open', '')
    field.current?.focus()
    field.current?.select()
  }, [])

  return (
    <dialog
      ref={dialog}
      aria-labelledby={`${id}-title`}
      onClose={onCancel}
      className="m-auto w-[min(26rem,calc(100vw-1rem))] rounded-sm border border-black/60 bg-surface p-0 text-foreground shadow-[0_18px_40px_rgb(0_0_0/0.55)] backdrop:bg-black/60"
    >
      <div className="flex items-center gap-2 border-b border-border chrome py-1.5 pr-1.5 pl-4">
        <h2 id={`${id}-title`} className="truncate text-base text-chrome-ink">
          {title}
        </h2>
        <Button
          variant="quietOnChrome"
          className="ml-auto px-1.5"
          aria-label={t('common.close')}
          icon={<X size={16} aria-hidden />}
          onClick={onCancel}
        />
      </div>
      <form
        className="flex flex-col gap-4 p-4"
        onSubmit={(event) => {
          event.preventDefault()
          if (trimmed) onSave(trimmed)
        }}
      >
        <label className={labelClass}>
          {t('sets.name')}
          <input
            ref={field}
            className={inputClass}
            value={name}
            required
            maxLength={80}
            autoComplete="off"
            onChange={(event) => setName(event.target.value)}
          />
        </label>
        <div className="flex justify-end gap-2">
          <Button onClick={onCancel}>{t('common.cancel')}</Button>
          {/* Enter in the field submits the form; the button saves the same way. */}
          <Button variant="primary" disabled={!trimmed} onClick={() => onSave(trimmed)}>
            {t('sets.save')}
          </Button>
        </div>
      </form>
    </dialog>
  )
}
