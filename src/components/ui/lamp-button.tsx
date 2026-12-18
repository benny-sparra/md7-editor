/**
 * An on/off setting as one of the MD-7's round lamp buttons: dark and flat while off, a bright lens
 * with a glow while on, its label beside it. A native button read as a switch, so Space and Enter
 * flip it and assistive technology says "on" or "off".
 */
import { useId, type ComponentProps } from 'react'

import { cn } from '@/lib/utils'

export function LampButton({
  label,
  on,
  onToggle,
  className,
  ...props
}: Omit<ComponentProps<'button'>, 'onClick' | 'children' | 'role'> & {
  label: string
  /** `undefined` while the state isn't known: the lamp stays dark and the button disabled. */
  on: boolean | undefined
  onToggle: (on: boolean) => void
}) {
  const labelId = useId()
  const buttonId = useId()
  return (
    <div className={cn('flex items-center gap-2', className)}>
      <button
        id={buttonId}
        type="button"
        role="switch"
        aria-checked={on === true}
        aria-labelledby={labelId}
        disabled={on === undefined || props.disabled}
        onClick={() => onToggle(!on)}
        {...props}
        className="group rounded-full p-0.5 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-glow disabled:cursor-not-allowed disabled:opacity-60"
      >
        <span
          aria-hidden
          className={cn(
            'block size-5 rounded-full border-2 motion-safe:transition-shadow motion-safe:duration-150',
            on
              ? 'border-lamp-rim lamp-lit'
              : 'border-field-edge bg-well group-hover:border-muted-foreground',
          )}
        />
      </button>
      <label id={labelId} htmlFor={buttonId} className="cursor-pointer text-sm text-heading">
        {label}
      </label>
    </div>
  )
}
