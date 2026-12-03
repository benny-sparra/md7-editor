/**
 * Toasts: short notices that float over the bottom corner rather than pushing the page about.
 * `ToastRegion`, once round the app, is where they stack; without one (a lone screen in a test) a
 * toast shows in place. A toast is on screen while its owner renders it. One with `onDismiss` has
 * a Dismiss button; with `autoDismiss` as well it goes by itself after a few seconds, held while
 * the pointer or focus is on it. Errors are alerts, everything else a status.
 */
import { X } from 'lucide-react'
import { createContext, use, useEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { useTranslation } from 'react-i18next'

import { cn } from '@/lib/utils'
import { Button } from './controls'

const TOAST_MS = 6_000

const Host = createContext<HTMLElement | null>(null)

export function ToastRegion({ children }: { children: ReactNode }) {
  const [host, setHost] = useState<HTMLElement | null>(null)
  return (
    <Host value={host}>
      {children}
      <div
        ref={setHost}
        className="pointer-events-none fixed right-4 bottom-4 z-50 flex w-[min(24rem,calc(100vw-2rem))] flex-col items-stretch gap-2 empty:hidden"
      />
    </Host>
  )
}

export function Toast({
  tone = 'info',
  icon,
  children,
  onDismiss,
  autoDismiss = false,
}: {
  tone?: 'info' | 'error'
  icon?: ReactNode
  children: ReactNode
  onDismiss?: () => void
  autoDismiss?: boolean
}) {
  const { t } = useTranslation()
  const host = use(Host)
  const [held, setHeld] = useState(false)
  // The latest handler, so a parent's re-render doesn't restart the timer.
  const dismiss = useRef(onDismiss)
  dismiss.current = onDismiss

  useEffect(() => {
    if (!autoDismiss || held) return
    const timer = setTimeout(() => dismiss.current?.(), TOAST_MS)
    return () => clearTimeout(timer)
  }, [autoDismiss, held])

  const toast = (
    <div
      role={tone === 'error' ? 'alert' : 'status'}
      onPointerEnter={() => setHeld(true)}
      onPointerLeave={() => setHeld(false)}
      onFocus={() => setHeld(true)}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setHeld(false)
      }}
      className={cn(
        'pointer-events-auto flex items-start gap-2 rounded-sm border bg-raised py-2 pr-1.5 pl-3 text-sm text-foreground shadow-[0_12px_30px_rgb(0_0_0/0.5)]',
        tone === 'error' ? 'border-error/50' : 'border-border-strong',
        !host && 'mb-4',
      )}
    >
      {icon && <span className="mt-0.5 shrink-0">{icon}</span>}
      <div className="min-w-0 flex-1 py-0.5">{children}</div>
      {onDismiss && (
        <Button
          variant="quiet"
          className="shrink-0 px-1.5"
          aria-label={t('common.dismiss')}
          icon={<X size={14} aria-hidden />}
          onClick={onDismiss}
        />
      )}
    </div>
  )
  return host ? createPortal(toast, host) : toast
}
