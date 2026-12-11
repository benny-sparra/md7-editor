/**
 * Asks for a Set's name, to make, rename or duplicate one. A modal `Dialog`, so Escape
 * cancels and focus returns to the button that opened it. The name field takes focus with its text
 * selected, and Enter saves.
 */
import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { Button, inputClass, labelClass } from '@/components/ui/controls'
import { Dialog } from '@/components/ui/dialog'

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
  const field = useRef<HTMLInputElement>(null)
  const [name, setName] = useState(initial)
  const trimmed = name.trim()

  // The Dialog focuses the field as it opens; this runs after, to select the text.
  useEffect(() => field.current?.select(), [])

  return (
    <Dialog
      title={title}
      initialFocus={field}
      onClose={onCancel}
      className="w-[min(26rem,calc(100vw-1rem))]"
      footer={
        <div className="flex justify-end border-t border-border px-4 py-3">
          {/* Enter in the field submits the form; the button saves the same way. */}
          <Button variant="primary" disabled={!trimmed} onClick={() => onSave(trimmed)}>
            {t('sets.save')}
          </Button>
        </div>
      }
    >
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
      </form>
    </Dialog>
  )
}
