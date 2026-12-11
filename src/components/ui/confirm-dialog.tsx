/**
 * An "are you sure?" question in a modal `Dialog`, so Escape cancels and focus returns to the
 * control that asked. The title bar's close button cancels and takes the initial focus, so Enter
 * never confirms by accident.
 */
import { CircleAlert } from 'lucide-react'
import { useId, type ReactNode } from 'react'

import { Button } from './controls'
import { Dialog } from './dialog'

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

  return (
    <Dialog
      open={open}
      title={title}
      closeLabel={closeLabel}
      initialFocus="close"
      aria-describedby={`${id}-body`}
      onClose={() => {
        // Closing after a confirm, when the owner has already set open to false, isn't a cancel.
        if (open) onCancel()
      }}
      className="w-[min(28rem,calc(100vw-1rem))]"
      footer={
        <div className="flex justify-end border-t border-border px-4 py-3">
          <Button variant="primary" onClick={onConfirm}>
            {confirmLabel}
          </Button>
        </div>
      }
    >
      <div className="flex gap-3 p-4">
        <CircleAlert size={24} aria-hidden className="shrink-0 text-warning" />
        <div id={`${id}-body`} className="min-w-0 text-sm">
          {children}
        </div>
      </div>
    </Dialog>
  )
}
