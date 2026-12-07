import type { KeyboardEvent } from 'react'

import { cn } from '@/lib/utils'

/*
 * Views as underline tabs (the Patches screen's views, a slot's edit area), lettered like the top nav: display face, bold,
 * uppercase, muted until chosen. The chosen tab is underlined in the screen's accent over a hairline
 * that runs under the group. One tab stop: the arrow keys, `Home` and `End` move and choose. It
 * renders the tablist only; the caller renders each panel with `id={`${idBase}-${id}-panel`}` and
 * `aria-labelledby={`${idBase}-${id}`}`.
 */
export function ViewTabs<T extends string>({
  label,
  items,
  value,
  onChange,
  idBase,
}: {
  label: string
  items: readonly { id: T; label: string }[]
  value: T
  onChange: (value: T) => void
  idBase: string
}) {
  const onKeyDown = (event: KeyboardEvent) => {
    const ids = items.map((item) => item.id)
    const at = ids.indexOf(value)
    const step = { ArrowLeft: -1, ArrowUp: -1, ArrowRight: 1, ArrowDown: 1 }[event.key]
    const next =
      event.key === 'Home'
        ? ids[0]
        : event.key === 'End'
          ? ids[ids.length - 1]
          : step === undefined
            ? undefined
            : ids[(at + step + ids.length) % ids.length]
    if (next === undefined) return
    event.preventDefault()
    onChange(next)
    document.getElementById(`${idBase}-${next}`)?.focus()
  }

  return (
    <div
      role="tablist"
      aria-label={label}
      tabIndex={-1}
      onKeyDown={onKeyDown}
      className="flex flex-wrap gap-x-6 border-b border-border"
    >
      {items.map((item) => {
        const selected = item.id === value
        return (
          <button
            key={item.id}
            type="button"
            role="tab"
            id={`${idBase}-${item.id}`}
            aria-selected={selected}
            aria-controls={`${idBase}-${item.id}-panel`}
            tabIndex={selected ? 0 : -1}
            onClick={() => onChange(item.id)}
            className={cn(
              '-mb-px cursor-pointer border-b-2 pt-1 pb-2 font-display text-sm font-bold tracking-[0.03em] whitespace-nowrap uppercase transition-colors motion-reduce:transition-none',
              selected
                ? 'border-accent text-heading'
                : 'border-transparent text-muted-foreground hover:text-heading',
            )}
          >
            {item.label}
          </button>
        )
      })}
    </div>
  )
}
