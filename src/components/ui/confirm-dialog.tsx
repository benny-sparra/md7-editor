/**
 * An "are you sure?" question in a native modal `<dialog>`, so Escape cancels and focus returns
 * to the control that asked. The title bar's close button cancels and takes the initial focus, so
 * Enter never confirms by accident.
 */
import { CircleAlert, X } from 'lucide-react'
import { useEffect, useId, useRef, type ReactNode } from 'react'

import { Button } from './controls'

interface ConfirmDialogProps {
  /** Shown while true. */
  open: boolean
  title: string
  children: ReactNode
  confirmLabel: string
  /** Accessible name of the title bar's close button, which cancels. */
  closeLabel: string
  onConfirm: () => void
  onCancel: () => void
}

export function ConfirmDialog({
  open,
  title,
  children,
  confirmLabel,
  closeLabel,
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
      className="m-auto w-[min(28rem,calc(100vw-1rem))] rounded-sm border border-black/60 bg-surface p-0 text-foreground shadow-[0_18px_40px_rgb(0_0_0/0.55)] backdrop:bg-black/60"
    >
      <div className="flex items-center gap-2 border-b border-border chrome py-1.5 pr-1.5 pl-4">
        <h2 id={`${id}-title`} className="text-base text-chrome-ink">
          {title}
        </h2>
        <Button
          data-cancel
          variant="quietOnChrome"
          className="ml-auto px-1.5"
          aria-label={closeLabel}
          icon={<X size={16} aria-hidden />}
          onClick={onCancel}
        />
      </div>
      <div className="flex gap-3 p-4">
        <CircleAlert size={24} aria-hidden className="shrink-0 text-warning" />
        <div id={`${id}-body`} className="min-w-0 text-sm">
          {children}
        </div>
      </div>
      <div className="flex justify-end px-4 pb-4">
        <Button variant="primary" onClick={onConfirm}>
          {confirmLabel}
        </Button>
      </div>
    </dialog>
  )
}
