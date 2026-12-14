import { useId, type KeyboardEvent } from 'react'

import { cn } from '@/lib/utils'

/** A choice of one from a few, side by side: radio buttons, so one tab stop moved with the arrows. */
export function Segmented<T extends string>({
  label,
  options,
  value,
  onChange,
}: {
  label: string
  options: readonly { value: T; label: string }[]
  value: T
  onChange: (value: T) => void
}) {
  const name = useId()

  const jump = (event: KeyboardEvent<HTMLInputElement>) => {
    const to = { Home: 0, End: options.length - 1 }[event.key]
    if (to === undefined) return
    event.preventDefault()
    const radios = event.currentTarget.closest('[role="radiogroup"]')?.querySelectorAll('input')
    radios?.[to].focus()
    onChange(options[to].value)
  }

  return (
    <div
      role="radiogroup"
      aria-label={label}
      className="flex rounded-sm border border-field-edge bg-well p-0.5"
    >
      {options.map((option) => (
        <label
          key={option.value}
          className={cn(
            'relative flex h-7 cursor-pointer items-center rounded-xs px-2.5 font-display text-[10px] font-semibold tracking-[0.12em] whitespace-nowrap uppercase has-focus-visible:outline-2 has-focus-visible:outline-glow',
            option.value === value
              ? 'bg-key text-key-ink shadow-[inset_0_-2px_0_var(--color-key-edge)]'
              : 'text-muted-foreground hover:text-heading',
          )}
        >
          <input
            type="radio"
            name={name}
            checked={option.value === value}
            onChange={() => onChange(option.value)}
            onKeyDown={jump}
            className="absolute inset-0 cursor-pointer opacity-0"
          />
          {option.label}
        </label>
      ))}
    </div>
  )
}
