/**
 * Toasts: short notices that float over the bottom corner rather than pushing the page about.
 * `ToastRegion`, once round the app, is where they stack; without one (a lone screen in a test) a
 * toast shows in place. A toast is on screen while its owner renders it, marked like a nav tab: a
 * selector knob that turns once as it arrives and a keyline along its foot, in its tone's colour.
 * One with `onDismiss` has a Dismiss button; with `autoDismiss` as well it goes by itself after a
 * few seconds, its keyline running down meanwhile, held while the pointer or focus is on it. Errors are alerts, everything else a status. `useDismissable`
 * lets a toast hide an error a hook keeps until the next one.
 */
import { X } from 'lucide-react'
import { createContext, use, useEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { useTranslation } from 'react-i18next'

import { cn } from '@/lib/utils'
import { Button } from './controls'
import { DetentKnob } from './disc'

/** How long an `autoDismiss` toast stays; `--animate-toast-countdown` in index.css matches it. */
const TOAST_MS = 6_000

type Tone = 'info' | 'warning' | 'error'

/** Each tone's knob and keyline. Results and progress take the signal orange. */
const TONES: Record<Tone, { text: string; bar: string }> = {
  info: { text: 'text-accent', bar: 'bg-accent' },
  warning: { text: 'text-warning', bar: 'bg-warning' },
  error: { text: 'text-error', bar: 'bg-error' },
}

const Host = createContext<HTMLElement | null>(null)

export function ToastRegion({ children }: { children: ReactNode }) {
  const [host, setHost] = useState<HTMLElement | null>(null)
  return (
    <Host value={host}>
      {children}
      <div
        ref={setHost}
        className="pointer-events-none fixed right-4 bottom-4 z-50 flex w-[min(24rem,calc(100vw-2rem))] flex-col items-stretch gap-2 [view-transition-name:toasts] empty:hidden"
      />
    </Host>
  )
}

/**
 * `value` until it's dismissed. A different value, or none, ends the dismissal, so a later error
 * shows again. For an error a hook holds with no way to clear it.
 */
export function useDismissable<T>(value: T | null): [shown: T | null, dismiss: () => void] {
  const [dismissed, setDismissed] = useState<T | null>(null)
  if (dismissed !== null && value !== dismissed) setDismissed(null)
  return [value === dismissed ? null : value, () => setDismissed(value)]
}

export function Toast({
  tone = 'info',
  icon,
  children,
  onDismiss,
  autoDismiss = false,
}: {
  tone?: Tone
  /** In place of the knob, such as a turning disc for work in progress. */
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
        'pointer-events-auto relative flex items-start gap-2.5 overflow-hidden rounded-sm border border-border-strong bg-raised pt-2 pr-1.5 pb-2.5 pl-3 text-sm text-foreground shadow-[0_12px_30px_rgb(0_0_0/0.5)] motion-safe:animate-enter',
        !host && 'mb-4',
      )}
    >
      <span className="flex min-h-6 shrink-0 items-center">
        {icon ?? (
          <DetentKnob
            position={0}
            size={27}
            className={cn(TONES[tone].text, 'motion-safe:animate-toast-knob')}
          />
        )}
      </span>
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
      {/* Keyed on `held`, so the countdown starts again from full when the toast is let go. */}
      <span
        key={held ? 'held' : 'running'}
        aria-hidden
        className={cn(
          'absolute inset-x-0 bottom-0 h-[3px] origin-left',
          TONES[tone].bar,
          autoDismiss && !held && 'motion-safe:animate-toast-countdown',
        )}
      />
    </div>
  )
  return host ? createPortal(toast, host) : toast
}
