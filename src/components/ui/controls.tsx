/**
 * Flat, square controls in the first-pass look (docs/plan/README.md §5). Every element gets one
 * utility per property, because `cn` does not resolve Tailwind conflicts.
 */
import type { ButtonHTMLAttributes, ReactNode } from 'react'

import { cn } from '@/lib/utils'

type ButtonVariant = 'primary' | 'secondary' | 'quiet'

const BUTTON_VARIANTS: Record<ButtonVariant, string> = {
  primary: 'border-accent bg-accent text-heading hover:bg-surface',
  secondary: 'border-border bg-surface text-surface-foreground hover:border-accent',
  quiet: 'border-transparent bg-transparent text-foreground hover:border-border',
}

interface ButtonProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'type'> {
  variant?: ButtonVariant
  icon?: ReactNode
}

export function Button({
  variant = 'secondary',
  icon,
  className,
  children,
  ...props
}: ButtonProps) {
  return (
    <button
      type="button"
      className={cn(
        'inline-flex items-center gap-2 border px-3 py-1.5 text-sm transition-colors disabled:cursor-not-allowed disabled:opacity-50',
        BUTTON_VARIANTS[variant],
        className,
      )}
      {...props}
    >
      {icon}
      {children}
    </button>
  )
}

/** A titled block on a screen. */
export function Panel({
  title,
  actions,
  children,
  className,
  labelledBy,
}: {
  title?: ReactNode
  actions?: ReactNode
  children?: ReactNode
  className?: string
  labelledBy?: string
}) {
  return (
    <section
      aria-labelledby={labelledBy}
      className={cn('border border-border bg-surface p-4', className)}
    >
      {(title || actions) && (
        <header className="mb-3 flex flex-wrap items-center justify-between gap-2">
          {title && (
            <h2 id={labelledBy} className="text-lg">
              {title}
            </h2>
          )}
          {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
        </header>
      )}
      {children}
    </section>
  )
}

type Tone = 'error' | 'warning' | 'info' | 'accent' | 'muted'

const TONES: Record<Tone, string> = {
  error: 'border-red-400 text-red-400',
  warning: 'border-amber-300 text-amber-300',
  info: 'border-sky-300 text-sky-300',
  accent: 'border-accent text-surface-foreground',
  muted: 'border-border text-muted-foreground',
}

export function Badge({
  tone = 'muted',
  children,
  className,
}: {
  tone?: Tone
  children: ReactNode
  className?: string
}) {
  return (
    <span
      className={cn('inline-flex items-center gap-1 border px-1.5 text-xs', TONES[tone], className)}
    >
      {children}
    </span>
  )
}

/** A boxed message, such as an error or a hint. */
export function Notice({
  tone = 'info',
  icon,
  children,
  className,
  id,
  role,
}: {
  tone?: Tone
  icon?: ReactNode
  children: ReactNode
  className?: string
  id?: string
  role?: 'alert' | 'status' | 'note'
}) {
  return (
    <div
      id={id}
      role={role}
      className={cn(
        'flex items-start gap-2 border-l-2 bg-surface px-3 py-2 text-sm',
        TONES[tone],
        className,
      )}
    >
      {icon && <span className="mt-0.5 shrink-0">{icon}</span>}
      <div className="min-w-0 text-foreground">{children}</div>
    </div>
  )
}

export const inputClass =
  'border border-border bg-background px-2 py-1 text-sm text-heading placeholder:text-muted-foreground disabled:opacity-50'

export const labelClass = 'flex flex-col gap-1 text-sm text-muted-foreground'
