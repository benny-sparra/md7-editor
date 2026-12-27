import { CircleAlert, Info, TriangleAlert } from 'lucide-react'
import { useEffect, useId, useRef, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'

import { cn } from '@/lib/utils'

const TONES = {
  info: { Icon: Info, button: 'text-muted-foreground hover:text-info', note: 'border-info/40' },
  warning: { Icon: TriangleAlert, button: 'text-warning', note: 'border-warning/40' },
  error: { Icon: CircleAlert, button: 'text-error', note: 'border-error/40' },
} as const

/**
 * An icon that opens a short note on click, for hints people only need to read once, or the
 * details behind a warning. Uses the native popover, so Escape and clicking elsewhere close it;
 * the invoker is its implicit anchor for `position-area` (see `.info-tip` in `src/index.css`).
 * `hover` makes it a tooltip too: it also opens on mouse hover and focus, stays open while the
 * pointer is over it, and describes the button. Touch has no hover, so there a second tap closes it.
 */
export function InfoTip({
  children,
  label,
  tone = 'info',
  className,
  hover = false,
}: {
  children: ReactNode
  label?: string
  tone?: keyof typeof TONES
  className?: string
  hover?: boolean
}) {
  const { t } = useTranslation()
  const id = useId()
  const { Icon, button, note } = TONES[tone]
  const invoker = useRef<HTMLButtonElement>(null)
  const tip = useRef<HTMLDivElement>(null)
  const hideTimer = useRef<number>(undefined)
  const openBeforeTap = useRef(false)

  // `source` keeps the button as the anchor. jsdom has no popover API.
  const show = () => {
    window.clearTimeout(hideTimer.current)
    tip.current?.togglePopover?.({ force: true, source: invoker.current ?? undefined })
  }
  const hide = () => {
    window.clearTimeout(hideTimer.current)
    tip.current?.togglePopover?.({ force: false })
  }
  // A short grace period lets the pointer cross the gap onto the note.
  const hideSoon = () => {
    window.clearTimeout(hideTimer.current)
    hideTimer.current = window.setTimeout(hide, 120)
  }
  useEffect(() => () => window.clearTimeout(hideTimer.current), [])

  // Touch fires these around every tap, which would close the note again, so only a mouse hovers.
  const hovering = hover && {
    onPointerEnter: (event: { pointerType: string }) => event.pointerType === 'mouse' && show(),
    onPointerLeave: (event: { pointerType: string }) => event.pointerType === 'mouse' && hideSoon(),
  }

  return (
    <>
      <button
        ref={invoker}
        type="button"
        popoverTarget={id}
        aria-describedby={hover ? id : undefined}
        {...hovering}
        // Read before the tap's own focus opens it, so the click knows a second tap from a first.
        onPointerDown={
          hover
            ? (event) => {
                openBeforeTap.current =
                  event.pointerType !== 'mouse' && !!tip.current?.matches(':popover-open')
              }
            : undefined
        }
        onFocus={hover ? show : undefined}
        onBlur={hover ? hide : undefined}
        // Hover or focus has already opened it, so only a second tap closes it.
        onClick={
          hover
            ? (event) => {
                event.preventDefault()
                if (openBeforeTap.current) hide()
                else show()
                openBeforeTap.current = false
              }
            : undefined
        }
        aria-label={label ?? t('common.moreInfo')}
        className={cn(
          'inline-flex size-6 cursor-help items-center justify-center rounded-full transition-colors',
          button,
          className,
        )}
      >
        <Icon size={16} aria-hidden />
      </button>
      <div
        ref={tip}
        {...hovering}
        id={id}
        popover="auto"
        role="note"
        className={cn(
          'info-tip m-0 max-w-xs rounded-sm border bg-raised px-3 py-2 text-sm text-foreground',
          note,
        )}
      >
        {children}
      </div>
    </>
  )
}
