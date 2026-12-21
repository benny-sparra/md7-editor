/**
 * The header's Set switcher: the active Set's name on a button that drops down a listbox of every
 * Set. The listbox is an `auto` popover, so Escape and a press elsewhere close it and hand focus
 * back; arrow keys, `Home` and `End` move between Sets and Enter or Space makes one active. The
 * Sets screen, in the nav, manages them.
 */
import { Check, ChevronDown } from 'lucide-react'
import { useId, useRef, useState, type KeyboardEvent } from 'react'
import { useTranslation } from 'react-i18next'

import { SdCardArt } from '@/components/card/sd-card-art'
import type { CardController } from '@/hooks/use-card'
import type { SetController } from '@/hooks/use-set'
import type { SetsController } from '@/hooks/use-sets'
import type { SetOnCard } from '@/lib/sets/drift'
import type { SetId } from '@/lib/sets/types'
import { cn } from '@/lib/utils'
import { useAppliedMark } from './applied-mark'
import { cardMark } from './card-mark'

/** The native popover gives light dismiss, Escape and focus return; jsdom lacks it. */
const POPOVER = typeof HTMLElement !== 'undefined' && 'showPopover' in HTMLElement.prototype

export function SetSwitcher({
  sets,
  set,
  card,
  standings,
}: {
  sets: SetsController
  set: SetController
  card: CardController
  /** Each Set's standing on the open card. */
  standings: ReadonlyMap<SetId, SetOnCard>
}) {
  const { t } = useTranslation()
  const id = useId()
  const popover = useRef<HTMLDivElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  const [open, setOpen] = useState(false)
  const { sets: list, activeId } = sets.state
  const active = set.state.record ?? sets.state.active
  const mark = useAppliedMark(set.state.record)
  const name = active?.name ?? t('sets.switcher.none')
  const { viaDevice } = card.state
  const activeOnCard = active ? standings.get(active.id) : undefined
  // What the open card says beats what was last applied from here.
  const markText = activeOnCard
    ? cardMark(t, activeOnCard, viaDevice)
    : mark === 'never'
      ? t('sets.switcher.notApplied')
      : mark === 'changed'
        ? t('sets.switcher.changed')
        : null

  const options = () =>
    Array.from(popover.current?.querySelectorAll<HTMLElement>('[role="option"]') ?? [])

  const close = () => {
    if (POPOVER) popover.current?.hidePopover()
    else {
      setOpen(false)
      trigger.current?.focus()
    }
  }

  const choose = (setId: SetId) => {
    if (setId !== activeId) sets.actions.select(setId)
    close()
  }

  const focusSelected = () => {
    const all = options()
    ;(all.find((option) => option.getAttribute('aria-selected') === 'true') ?? all[0])?.focus()
  }

  const onListKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const all = options()
    const at = all.indexOf(document.activeElement as HTMLElement)
    const move: Record<string, number> = {
      ArrowDown: Math.min(at + 1, all.length - 1),
      ArrowUp: Math.max(at - 1, 0),
      Home: 0,
      End: all.length - 1,
    }
    if (event.key in move) {
      event.preventDefault()
      all[move[event.key]!]?.focus()
    } else if (event.key === 'Escape' && !POPOVER) {
      close()
    }
  }

  return (
    <div className="flex min-w-0 flex-col">
      <button
        ref={trigger}
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={id}
        aria-label={t('sets.switcher.label', { name })}
        aria-describedby={markText ? `${id}-mark` : undefined}
        popoverTarget={POPOVER ? id : undefined}
        // Pressing it while open leaves focus in the list, so the list's blur doesn't close it
        // before the press does, which would open it again.
        onMouseDown={open ? (event) => event.preventDefault() : undefined}
        onClick={
          POPOVER
            ? undefined
            : () => {
                if (open) return close()
                setOpen(true)
                requestAnimationFrame(focusSelected)
              }
        }
        className="flex w-full min-w-0 items-center gap-2 rounded-sm border border-accent bg-well px-3 py-1.5 text-left text-sm text-chrome-ink hover:border-glow sm:min-h-12"
      >
        <SdCardArt strokeWidth={4.5} className="h-5 w-4 text-accent" />
        <span className="flex min-w-0 flex-1 flex-col leading-tight">
          <span className="truncate text-chrome-ink">{name}</span>
          {markText && (
            // No room for it on a phone, where it is still the button's description.
            <span id={`${id}-mark`} className="truncate text-xs text-accent max-sm:sr-only">
              {markText}
            </span>
          )}
        </span>
        <ChevronDown size={14} aria-hidden className="shrink-0 text-chrome-ink-muted" />
      </button>
      <div
        ref={popover}
        id={id}
        role="listbox"
        aria-label={t('sets.switcher.list')}
        // Focus sits on the options; the list itself only catches their keys.
        tabIndex={-1}
        popover={POPOVER ? 'auto' : undefined}
        hidden={!POPOVER && !open}
        onToggle={(event) => {
          const opened = event.newState === 'open'
          setOpen(opened)
          if (opened) focusSelected()
        }}
        onKeyDown={onListKeyDown}
        // Tabbing away closes it, as the list holds focus only while it's in use.
        onBlur={(event) => {
          if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
            if (POPOVER) popover.current?.hidePopover()
            else setOpen(false)
          }
        }}
        className="row-menu m-0 max-h-72 w-72 overflow-y-auto rounded-sm border border-border-strong bg-raised p-1 text-sm text-foreground"
      >
        {list.length === 0 ? (
          <div
            role="option"
            aria-selected={false}
            aria-disabled
            tabIndex={-1}
            className="px-3 py-1.5 text-muted-foreground"
          >
            {t('sets.switcher.empty')}
          </div>
        ) : (
          list.map((item) => {
            const selected = item.id === activeId
            const standing = standings.get(item.id)
            return (
              <div
                key={item.id}
                role="option"
                aria-selected={selected}
                tabIndex={-1}
                onClick={() => choose(item.id)}
                onKeyDown={(event) => {
                  if (event.key !== 'Enter' && event.key !== ' ') return
                  event.preventDefault()
                  choose(item.id)
                }}
                className={cn(
                  'flex cursor-pointer items-center gap-2 rounded-xs px-3 py-1.5 hover:bg-raised-hover focus-visible:-outline-offset-2',
                  selected ? 'text-heading' : 'text-foreground',
                )}
              >
                <span className="min-w-0 flex-1 truncate">{item.name}</span>
                <span className="flex shrink-0 flex-col items-end text-xs text-muted-foreground">
                  <span>{t('sets.samples', { count: Object.keys(item.files).length })}</span>
                  {standing && (
                    <span className="text-heading">{cardMark(t, standing, viaDevice)}</span>
                  )}
                </span>
                <Check
                  size={14}
                  aria-hidden
                  className={cn('shrink-0 text-glow', !selected && 'invisible')}
                />
              </div>
            )
          })
        )}
      </div>
    </div>
  )
}
