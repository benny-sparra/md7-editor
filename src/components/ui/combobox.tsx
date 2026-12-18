/**
 * A list of many choices behind a button, with a text box at the top of the list that narrows it
 * (the PrimeVue "Select with filter" shape). The button is the combobox: Enter, Space or the
 * arrow keys open the list and move focus to the filter box. There the arrow keys move through
 * what is left, Enter chooses and Escape closes and returns to the button.
 */
import { ChevronDown, Search } from 'lucide-react'
import { useId, useRef, useState, type FocusEvent, type KeyboardEvent } from 'react'

import { cn } from '@/lib/utils'
import { inputClass } from './controls'

export function Combobox({
  options,
  value,
  onChange,
  disabled,
  text,
  filterLabel,
  emptyText,
  className,
  ...props
}: {
  options: readonly (readonly [number, string])[]
  value: number | undefined
  onChange: (value: number) => void
  /** What the button says while `value` is unknown. */
  text: string
  /** The filter box's name. */
  filterLabel: string
  /** Shown in the list when the filter matches nothing. */
  emptyText: string
  disabled?: boolean
  className?: string
  id?: string
  'aria-describedby'?: string
}) {
  const listId = useId()
  const button = useRef<HTMLButtonElement>(null)
  const filter = useRef<HTMLInputElement>(null)
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [active, setActive] = useState(0)

  const chosen = options.find(([v]) => v === value)?.[1]
  const needle = query.trim().toLowerCase()
  const shown = needle ? options.filter(([, name]) => name.toLowerCase().includes(needle)) : options
  const current = Math.min(active, shown.length - 1)
  const optionId = (v: number) => `${listId}-${v}`

  const show = () => {
    setQuery('')
    setActive(
      Math.max(
        0,
        options.findIndex(([v]) => v === value),
      ),
    )
    setOpen(true)
    // The box exists once the list is drawn.
    requestAnimationFrame(() => filter.current?.focus())
  }
  const close = (refocus: boolean) => {
    setOpen(false)
    if (refocus) button.current?.focus()
  }
  const choose = (v: number) => {
    onChange(v)
    close(true)
  }

  const onButtonKey = (event: KeyboardEvent) => {
    if (['ArrowDown', 'ArrowUp', 'Enter', ' '].includes(event.key)) {
      event.preventDefault()
      show()
    }
  }

  const onFilterKey = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault()
      const step = event.key === 'ArrowDown' ? 1 : -1
      setActive((Math.max(current, 0) + step + shown.length) % Math.max(shown.length, 1))
    } else if (event.key === 'Enter') {
      event.preventDefault()
      if (shown[current]) choose(shown[current][0])
    } else if (event.key === 'Escape' || event.key === 'Tab') {
      if (event.key === 'Escape') {
        event.preventDefault()
        event.stopPropagation()
      }
      close(event.key === 'Escape')
    }
  }

  // Focus leaving the button and the list together closes it, as clicking elsewhere does.
  const onBlur = (event: FocusEvent) => {
    if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false)
  }

  return (
    <div className={cn('relative', className)} onBlur={onBlur}>
      <button
        {...props}
        ref={button}
        type="button"
        role="combobox"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={listId}
        disabled={disabled}
        onClick={() => (open ? close(false) : show())}
        onKeyDown={onButtonKey}
        className={cn(inputClass, 'flex w-full items-center justify-between gap-2 text-left')}
      >
        <span className="truncate">{chosen ?? text}</span>
        <ChevronDown size={16} aria-hidden className="shrink-0 text-muted-foreground" />
      </button>
      {open && (
        <div className="absolute z-20 mt-1 w-full rounded-sm border border-field-edge bg-surface shadow-lg">
          <div className="relative border-b border-border p-2">
            <Search
              size={14}
              aria-hidden
              className="pointer-events-none absolute top-1/2 left-4 -translate-y-1/2 text-muted-foreground"
            />
            <input
              ref={filter}
              type="text"
              autoComplete="off"
              spellCheck={false}
              aria-label={filterLabel}
              aria-controls={listId}
              aria-activedescendant={shown[current] ? optionId(shown[current][0]) : undefined}
              className={cn(inputClass, 'w-full pl-8')}
              value={query}
              onChange={(event) => {
                setQuery(event.target.value)
                setActive(0)
              }}
              onKeyDown={onFilterKey}
            />
          </div>
          <div
            id={listId}
            role="listbox"
            aria-label={filterLabel}
            className="max-h-64 overflow-auto py-1 text-sm"
          >
            {shown.map(([v, name], index) => (
              <div
                key={v}
                id={optionId(v)}
                role="option"
                tabIndex={-1}
                aria-selected={v === value}
                ref={(node) => {
                  if (index === current) node?.scrollIntoView?.({ block: 'nearest' })
                }}
                // Mouse down, so the filter box keeps focus and the list stays until the choice.
                onMouseDown={(event) => {
                  event.preventDefault()
                  choose(v)
                }}
                className={cn(
                  'cursor-pointer px-3 py-1.5',
                  index === current && 'bg-well',
                  v === value && 'font-semibold text-heading',
                )}
              >
                {name}
              </div>
            ))}
            {shown.length === 0 && (
              <div className="px-3 py-1.5 text-muted-foreground">{emptyText}</div>
            )}
          </div>
        </div>
      )}
    </div>
  )
}
