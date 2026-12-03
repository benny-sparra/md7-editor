import { useId } from 'react'

import { cn } from '@/lib/utils'

/** A small labelled on/off switch for a list filter, label first in the table-header lettering. */
export function Switch({
  label,
  checked,
  onChange,
}: {
  label: string
  checked: boolean
  onChange: (checked: boolean) => void
}) {
  const id = useId()
  return (
    <label
      htmlFor={id}
      className="flex cursor-pointer items-center gap-2 font-display text-[10px] tracking-[0.14em] text-muted-foreground uppercase"
    >
      {label}
      <input
        id={id}
        type="checkbox"
        role="switch"
        checked={checked}
        aria-checked={checked}
        onChange={(event) => onChange(event.target.checked)}
        className={cn(
          'relative h-4 w-7 cursor-pointer appearance-none rounded-full border border-field-edge bg-well transition-colors motion-reduce:transition-none',
          "before:absolute before:top-px before:left-px before:size-3 before:rounded-full before:bg-key before:transition-[left] before:content-[''] motion-reduce:before:transition-none",
          'checked:border-accent checked:bg-accent checked:before:left-[calc(100%-13px)] checked:before:bg-on-accent',
        )}
      />
    </label>
  )
}
