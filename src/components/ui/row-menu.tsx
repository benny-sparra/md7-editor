import { EllipsisVertical } from 'lucide-react'
import { useId, useRef, useState, type KeyboardEvent, type MouseEvent, type ReactNode } from 'react'

import { cn } from '@/lib/utils'
import { Button, type ButtonSize, type ButtonVariant } from './controls'
import { IconButton } from './icon-button'

export interface RowMenuItem {
  label: string
  onSelect: () => void
  /** A destructive action, shown in the error colour. */
  danger?: boolean
  /**
   * Shown but not usable: it stays in the arrow-key order, as menus keep unavailable items, and
   * `description` says why.
   */
  disabled?: boolean
  /** Read after the label, such as why the item is disabled. */
  description?: string
}

/** The native popover gives light dismiss, Escape and focus return; jsdom lacks it. */
const POPOVER = typeof HTMLElement !== 'undefined' && 'showPopover' in HTMLElement.prototype

/**
 * A kebab button that drops down a short menu of text actions for one row. The menu is an `auto`
 * popover invoked by the button, so it sits in the top layer (clear of scrolling tables), closes
 * on Escape or a press elsewhere and hands focus back. Arrow keys, `Home` and `End` move between
 * items (see `.row-menu` in `src/index.css` for placement). It sets no `display`, which would
 * override the popover’s own hiding while closed.
 */
export function RowMenu({
  label,
  items,
  variant = 'quiet',
  size,
  className = 'px-1.5 text-muted-foreground hover:text-foreground',
  tabIndex,
  icon = <EllipsisVertical size={16} aria-hidden />,
  text,
  triggerProps,
}: {
  label: string
  items: RowMenuItem[]
  /** The trigger's icon, a kebab unless given. */
  icon?: ReactNode
  variant?: ButtonVariant
  size?: ButtonSize
  /** Replaces the trigger's default padding and colours. */
  className?: string
  tabIndex?: number
  /** Shown beside the icon on the trigger, which then has no tooltip; `label` stays its name. */
  text?: string
  /** More props for the trigger, such as a toolbar's roving focus. */
  triggerProps?: { tabIndex?: number; 'data-roving'?: string; onFocus?: () => void }
}) {
  const id = useId()
  const menu = useRef<HTMLDivElement>(null)
  const [open, setOpen] = useState(false)

  const itemButtons = () =>
    Array.from(menu.current?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]') ?? [])

  const close = () => {
    if (POPOVER) menu.current?.hidePopover()
    else setOpen(false)
  }

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const buttons = itemButtons()
    const at = buttons.indexOf(document.activeElement as HTMLButtonElement)
    const move: Record<string, number> = {
      ArrowDown: (at + 1) % buttons.length,
      ArrowUp: (at - 1 + buttons.length) % buttons.length,
      Home: 0,
      End: buttons.length - 1,
    }
    if (event.key in move) {
      event.preventDefault()
      buttons[move[event.key]!]?.focus()
    } else if (event.key === 'Escape' && !POPOVER) {
      setOpen(false)
      document.querySelector<HTMLButtonElement>(`[aria-controls="${id}"]`)?.focus()
    }
  }

  const trigger = {
    variant,
    size,
    className,
    tabIndex,
    icon,
    'aria-haspopup': 'menu' as const,
    'aria-expanded': open,
    'aria-controls': id,
    popoverTarget: POPOVER ? id : undefined,
    // Pressing it while open leaves focus in the menu, so the menu's blur doesn't close it before
    // the press does, which would open it again.
    onMouseDown: open ? (event: MouseEvent) => event.preventDefault() : undefined,
    onClick: POPOVER ? undefined : () => setOpen(!open),
    ...triggerProps,
  }
  return (
    <>
      {text === undefined ? (
        <IconButton label={label} tooltip={false} {...trigger} />
      ) : (
        <Button aria-label={label === text ? undefined : label} {...trigger}>
          {text}
        </Button>
      )}
      <div
        ref={menu}
        id={id}
        popover={POPOVER ? 'auto' : undefined}
        hidden={!POPOVER && !open}
        role="menu"
        tabIndex={-1}
        aria-label={label}
        onToggle={(event) => {
          const opened = event.newState === 'open'
          setOpen(opened)
          if (opened) itemButtons()[0]?.focus()
        }}
        onKeyDown={onKeyDown}
        // Tabbing away closes it, as a menu holds focus only while it's in use.
        onBlur={(event) => {
          if (!event.currentTarget.contains(event.relatedTarget as Node | null)) close()
        }}
        className="row-menu m-0 min-w-40 rounded-sm border border-border-strong bg-raised p-1 text-sm text-foreground"
      >
        {items.map((item, index) => (
          <button
            key={item.label}
            type="button"
            role="menuitem"
            tabIndex={-1}
            aria-disabled={item.disabled || undefined}
            aria-describedby={item.description ? `${id}-${index}-why` : undefined}
            onClick={() => {
              if (item.disabled) return
              close()
              item.onSelect()
            }}
            className={cn(
              'block w-full rounded-xs px-3 py-1.5 text-left whitespace-nowrap focus-visible:-outline-offset-2',
              item.disabled ? 'cursor-not-allowed text-muted-foreground' : 'hover:bg-raised-hover',
              !item.disabled && (item.danger ? 'text-error' : 'text-foreground'),
            )}
          >
            {item.label}
            {item.description && (
              <span id={`${id}-${index}-why`} hidden>
                {item.description}
              </span>
            )}
          </button>
        ))}
      </div>
    </>
  )
}
