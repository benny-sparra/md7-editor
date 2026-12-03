/**
 * An "are you sure?" question in a native modal `<dialog>`, so Escape cancels and focus returns
 * to the control that asked. Cancel takes the initial focus, so Enter never confirms by accident.
 */
import { useEffect, useId, useRef, type ReactNode } from 'react'

import { Button } from './controls'

interface ConfirmDialogProps {
  /** Shown while true. */
  open: boolean
  title: string
  children: ReactNode
  confirmLabel: string
  cancelLabel: string
  onConfirm: () => void
  onCancel: () => void
}

export function ConfirmDialog({
  open,
  title,
  children,
  confirmLabel,
  cancelLabel,
  onConfirm,
  onCancel,
}: ConfirmDialogProps) {
  const id = useId()
  const dialog = useRef<HTMLDialogElement>(null)

  useEffect(() => {
    const element = dialog.current
    if (!element) return
    // jsdom has no showModal or close.
    if (open && !element.open) {
      if (element.showModal) element.showModal()
      else element.setAttribute('open', '')
      element.querySelector<HTMLElement>('[data-cancel]')?.focus()
    } else if (!open && element.open) {
      if (element.close) element.close()
      else element.removeAttribute('open')
    }
  }, [open])

  return (
    <dialog
      ref={dialog}
      aria-labelledby={`${id}-title`}
      aria-describedby={`${id}-body`}
      onClose={() => {
        if (open) onCancel()
      }}
      className="m-auto w-[min(28rem,calc(100vw-1rem))] rounded-sm border border-black/60 bg-surface p-4 text-foreground shadow-[0_18px_40px_rgb(0_0_0/0.55)] backdrop:bg-black/60"
    >
      <h2 id={`${id}-title`} className="text-base text-heading">
        {title}
      </h2>
      <div id={`${id}-body`} className="mt-2 text-sm">
        {children}
      </div>
      <div className="mt-4 flex justify-end gap-2">
        <Button data-cancel onClick={onCancel}>
          {cancelLabel}
        </Button>
        <Button variant="primary" onClick={onConfirm}>
          {confirmLabel}
        </Button>
      </div>
    </dialog>
  )
}
