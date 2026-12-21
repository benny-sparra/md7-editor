/**
 * The app's modal window: a native modal `<dialog>` with a chrome title bar and a close button, so
 * Escape closes it, the page behind is inert and focus returns to the control that opened it. Every
 * way out (the close button, Escape, a backdrop click with `lightDismiss`, or the owner unmounting
 * it) closes the element, which is what hands focus back. The title bar, the `toolbar` and the
 * `footer` stay put: only the body between them scrolls. Toasts raised inside it stack over its corner: the page's
 * toast region is behind the backdrop, out of sight and inert.
 */
import { X } from 'lucide-react'
import {
  useId,
  useLayoutEffect,
  useRef,
  type DialogHTMLAttributes,
  type ReactNode,
  type RefObject,
} from 'react'
import { useTranslation } from 'react-i18next'

import { cn } from '@/lib/utils'
import { Button } from './controls'
import { ToastRegion } from './toast'

// jsdom has no showModal or close.
function show(element: HTMLDialogElement) {
  if (element.showModal) element.showModal()
  else element.setAttribute('open', '')
}

function hide(element: HTMLDialogElement) {
  if (element.close) element.close()
  else element.removeAttribute('open')
}

export interface DialogProps extends Omit<
  DialogHTMLAttributes<HTMLDialogElement>,
  'title' | 'open' | 'onClose' | 'onCancel' | 'aria-labelledby'
> {
  /** Shown while true. Leave it out for a dialog that is mounted only while it is open. */
  open?: boolean
  title: ReactNode
  /** Beside the title in the title bar, such as a count. */
  aside?: ReactNode
  /** The close button's accessible name; "Close" by default. */
  closeLabel?: string
  /** Runs once the dialog has closed, by any route. */
  onClose: () => void
  /**
   * Runs in place of closing when the close button or Escape is used, so the owner can ask first.
   * The owner closes the dialog by unmounting it or setting `open` to false.
   */
  onDismiss?: () => void
  /** False while the dialog must stay open, such as during a write: the close button and Escape do nothing. */
  dismissible?: boolean
  /** A click on the backdrop closes it, as Escape does. */
  lightDismiss?: boolean
  /** What takes the first focus: the close button, or an element inside. The browser's choice otherwise. */
  initialFocus?: 'close' | RefObject<HTMLElement | null>
  /** Sets the width, such as `w-[min(30rem,calc(100vw-1rem))]`. */
  className?: string
  /** Stays under the title bar while the body scrolls, such as buttons that step to another item. */
  toolbar?: ReactNode
  /** Stays under the body while it scrolls, such as the dialog's action. */
  footer?: ReactNode
  /** The title bar's fill: the chrome, or signal orange with dark ink, whatever the screen's tone. */
  tone?: 'chrome' | 'signal'
  children: ReactNode
}

export function Dialog({
  open = true,
  title,
  aside,
  closeLabel,
  onClose,
  onDismiss,
  dismissible = true,
  lightDismiss = false,
  initialFocus,
  className,
  toolbar,
  footer,
  tone = 'chrome',
  children,
  ...props
}: DialogProps) {
  const { t } = useTranslation()
  const titleId = useId()
  const dialog = useRef<HTMLDialogElement>(null)
  // The close button reports its close at once; the close event that follows is then skipped.
  const reported = useRef(false)

  useLayoutEffect(() => {
    const element = dialog.current
    if (!element) return
    if (open && !element.open) {
      reported.current = false
      show(element)
      const target =
        initialFocus === 'close'
          ? element.querySelector<HTMLElement>('[data-dialog-close]')
          : initialFocus?.current
      target?.focus()
    } else if (!open && element.open) {
      hide(element)
    }
  }, [open, initialFocus])

  // Closing before the element leaves the page returns focus to the control that opened it.
  useLayoutEffect(() => {
    const element = dialog.current
    return () => {
      if (element?.open) hide(element)
    }
  }, [])

  const close = () => {
    const element = dialog.current
    if (!element) return
    // jsdom's fallback fires no close event to skip.
    reported.current = typeof element.close === 'function'
    hide(element)
    onClose()
  }

  const dismiss = () => {
    if (!dismissible) return
    if (onDismiss) onDismiss()
    else close()
  }

  return (
    <dialog
      ref={dialog}
      aria-labelledby={titleId}
      {...(lightDismiss ? { closedby: 'any' } : {})}
      {...props}
      onCancel={(event) => {
        // React bubbles this from a dialog inside this one, which is that dialog's business.
        if (event.target !== event.currentTarget) return
        // Escape, or a backdrop click with lightDismiss. Left alone, the browser closes the dialog.
        if (!dismissible || onDismiss) event.preventDefault()
        if (dismissible) onDismiss?.()
      }}
      onClose={() => {
        if (reported.current) {
          reported.current = false
          return
        }
        // A close queued before the dialog opened again (StrictMode re-runs effects) is stale.
        if (!dialog.current?.open) onClose()
      }}
      className={cn(
        'm-auto max-h-[calc(100dvh-2rem)] flex-col overflow-hidden rounded-sm border border-black/60 bg-surface p-0 text-foreground shadow-[0_18px_40px_rgb(0_0_0/0.55)] backdrop:bg-black/60 open:flex',
        className,
      )}
    >
      <ToastRegion>
        <div
          className={cn(
            'flex items-center gap-2 border-b border-border py-1.5 pr-1.5 pl-4',
            tone === 'signal' ? 'bg-signal text-on-accent' : 'chrome',
          )}
        >
          <h2
            id={titleId}
            className={cn(
              'truncate text-base',
              tone === 'signal' ? 'text-on-accent' : 'text-chrome-ink',
            )}
          >
            {title}
          </h2>
          {aside}
          <Button
            data-dialog-close
            variant={tone === 'signal' ? 'quietOnAccent' : 'quietOnChrome'}
            className="ml-auto px-1.5"
            aria-label={closeLabel ?? t('common.close')}
            icon={<X size={16} aria-hidden />}
            disabled={!dismissible}
            onClick={dismiss}
          />
        </div>
        {toolbar}
        <div className="relative min-h-0 grow overflow-y-auto">{children}</div>
        {footer}
      </ToastRegion>
    </dialog>
  )
}
