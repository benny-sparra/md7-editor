/**
 * Machined controls in the flat ink and signal-orange look (`src/index.css`). Every element gets one
 * utility per property, because `cn` does not resolve Tailwind conflicts.
 */
import type { ComponentProps, ReactNode } from 'react'

import { cn } from '@/lib/utils'
import { Grille } from './grille'

export type ButtonVariant =
  'primary' | 'secondary' | 'quiet' | 'quietOnChrome' | 'quietOnAccent' | 'onKey'
export type ButtonSize = 'md' | 'sm' | 'icon'

const BUTTON_VARIANTS: Record<ButtonVariant, string> = {
  primary:
    'machined-accent text-on-accent disabled:bg-none disabled:bg-raised disabled:text-muted-foreground',
  secondary: 'button-secondary',
  quiet: 'border border-transparent bg-transparent text-foreground hover:bg-raised',
  quietOnChrome: 'border border-transparent bg-transparent text-chrome-ink hover:bg-white/6',
  /** On a signal-orange fill: dark ink, and a dark focus ring, as the orange one wouldn't show. */
  quietOnAccent:
    'border border-transparent bg-transparent text-on-accent hover:bg-black/10 focus-visible:outline-on-accent',
  /** On a kit key cap: takes the cap's own ink, so it reads on white, smoked and lit keys. */
  onKey: 'border border-transparent bg-transparent text-current hover:bg-current/15',
}

const BUTTON_SIZES: Record<ButtonSize, string> = {
  md: 'gap-2 px-3 py-1.5 text-sm',
  /** 24px high, the smallest target WCAG 2.2 AA allows, for a line of text. */
  sm: 'h-6 gap-1.5 px-2 text-xs',
  /** A small square for an icon alone. */
  icon: 'size-6 justify-center p-0 text-xs',
}

export interface ButtonProps extends Omit<ComponentProps<'button'>, 'type'> {
  variant?: ButtonVariant
  size?: ButtonSize
  /** `display` sets the label in the heading face, for a dialog's main action. */
  face?: 'body' | 'display'
  icon?: ReactNode
}

export function Button({
  variant = 'secondary',
  size = 'md',
  face = 'body',
  icon,
  className,
  children,
  ...props
}: ButtonProps) {
  return (
    <button
      type="button"
      className={cn(
        'inline-flex items-center rounded-sm whitespace-nowrap transition-colors disabled:cursor-not-allowed disabled:opacity-60',
        BUTTON_SIZES[size],
        face === 'display' ? 'font-display font-bold tracking-[0.06em] uppercase' : 'font-medium',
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
  compact = false,
  stickyHeader = false,
}: {
  title?: ReactNode
  actions?: ReactNode
  children?: ReactNode
  className?: string
  labelledBy?: string
  /** Slimmer, for a small window. */
  compact?: boolean
  /** Keeps the header at the top of the window while a long panel scrolls under it. */
  stickyHeader?: boolean
}) {
  return (
    <section
      aria-labelledby={labelledBy}
      className={cn(
        'rounded-sm border border-border bg-surface',
        compact ? 'p-2' : 'p-4',
        className,
      )}
    >
      {(title || actions) && (
        <header
          data-sticky-header={stickyHeader || undefined}
          className={cn(
            'flex flex-wrap items-center justify-between gap-2',
            stickyHeader && 'sticky top-0 z-10',
            compact ? 'mb-2' : 'mb-4',
            title && 'rounded-t-sm border-b border-border chrome',
            title && (compact ? '-mx-2 -mt-2 px-2 py-1' : '-mx-4 -mt-4 px-4 py-2'),
          )}
        >
          {title && (
            <div className="flex items-center gap-3">
              <Grille slots={2} className={compact ? 'h-4' : 'h-5'} />
              <h2
                id={labelledBy}
                className={cn('text-chrome-ink', compact ? 'text-sm' : 'text-lg')}
              >
                {title}
              </h2>
            </div>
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
  error: 'border-error/50 text-error',
  warning: 'border-warning/50 text-warning',
  info: 'border-info/50 text-info',
  accent: 'border-glow/50 text-glow',
  muted: 'border-border-strong text-muted-foreground',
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
      className={cn(
        'inline-flex items-center gap-1 rounded-xs border px-1.5 text-xs font-medium',
        TONES[tone],
        className,
      )}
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
        'flex items-start gap-2 rounded-sm border bg-raised px-3 py-2 text-sm',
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
  'field rounded-xs px-2 py-1 text-sm text-heading placeholder:text-muted-foreground disabled:opacity-50'

export const labelClass = 'flex flex-col gap-1 text-sm text-muted-foreground'
