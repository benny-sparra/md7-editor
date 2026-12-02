import { CircleAlert, Info, TriangleAlert } from 'lucide-react'
import { useId, type ReactNode } from 'react'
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
 */
export function InfoTip({
  children,
  label,
  tone = 'info',
  className,
}: {
  children: ReactNode
  label?: string
  tone?: keyof typeof TONES
  className?: string
}) {
  const { t } = useTranslation()
  const id = useId()
  const { Icon, button, note } = TONES[tone]
  return (
    <>
      <button
        type="button"
        popoverTarget={id}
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
