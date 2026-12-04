import { useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'

import { cn } from '@/lib/utils'

/*
 * A rocker switch for tabs, as printed on the MD-7's panel: a recessed track with a white key-cap
 * thumb that slides to the chosen position. It lies flat on narrow screens. From `md`, `vertical`
 * stands it up the side as a plain list whose right edge divides it from the panel; the length of
 * that edge beside the chosen tab lights orange and slides like the thumb. It renders the tablist only; the caller renders the panel with
 * `id={`${idBase}-${value}-panel`}` and `aria-labelledby={`${idBase}-${value}`}`.
 */

export interface RockerItem<T extends string> {
  id: T
  label: ReactNode
}

type Box = { top: number; left: number; width: number; height: number }

export function Rocker<T extends string>({
  label,
  items,
  value,
  onChange,
  idBase,
  vertical = false,
  className,
}: {
  label: string
  items: readonly RockerItem<T>[]
  value: T
  onChange: (value: T) => void
  idBase: string
  vertical?: boolean
  className?: string
}) {
  const listRef = useRef<HTMLDivElement>(null)
  const [thumb, setThumb] = useState<Box | null>(null)

  useLayoutEffect(() => {
    const list = listRef.current
    if (!list) return
    const measure = () => {
      const tab = list.querySelector<HTMLElement>('[aria-selected="true"]')
      setThumb(
        tab
          ? {
              top: tab.offsetTop,
              left: tab.offsetLeft,
              width: tab.offsetWidth,
              height: tab.offsetHeight,
            }
          : null,
      )
    }
    measure()
    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(measure)
    observer.observe(list)
    return () => observer.disconnect()
  }, [value])

  const onKey = (event: KeyboardEvent<HTMLDivElement>) => {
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
      ref={listRef}
      role="tablist"
      aria-label={label}
      tabIndex={-1}
      onKeyDown={onKey}
      className={cn(
        'relative flex w-fit max-w-full flex-wrap rounded-sm border border-raised bg-well p-0.5',
        vertical &&
          'md:h-full md:w-full md:flex-col md:flex-nowrap md:rounded-none md:border-0 md:border-r md:border-border-strong md:bg-transparent md:p-0',
        className,
      )}
    >
      {thumb && (
        <span
          aria-hidden
          className={cn(
            'absolute rounded-xs bg-key shadow-[inset_0_-2px_0_var(--color-key-edge)] transition-[top,left,width,height] duration-300 ease-[cubic-bezier(0.3,1.3,0.5,1)] motion-reduce:transition-none',
            vertical && 'md:hidden',
          )}
          style={thumb}
        />
      )}
      {thumb && vertical && (
        <span
          aria-hidden
          className="absolute -right-0.5 hidden w-[3px] bg-accent transition-[top,height] duration-300 ease-[cubic-bezier(0.3,1.3,0.5,1)] motion-reduce:transition-none md:block"
          style={{ top: thumb.top, height: thumb.height }}
        />
      )}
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
              'relative cursor-pointer px-3 py-1.5 text-left font-display text-xs font-semibold tracking-[0.12em] whitespace-nowrap uppercase transition-colors',
              selected
                ? cn('text-key-ink', vertical && 'md:text-heading')
                : 'text-muted-foreground hover:text-heading',
            )}
          >
            {item.label}
          </button>
        )
      })}
    </div>
  )
}
