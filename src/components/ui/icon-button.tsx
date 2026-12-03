import { useEffect, useId, useRef, type ReactNode } from 'react'

import { Button, type ButtonProps } from './controls'

/**
 * An icon-only button whose label also shows as a tooltip on hover and keyboard focus. The tooltip
 * repeats the accessible name, so it is hidden from assistive tech. It stays open while the pointer
 * is over it and Escape closes it (WCAG 1.4.13). A manual popover keeps it in the top layer, so
 * scrolling tables and panels don't clip it. `tooltip={false}` leaves it out where the icon speaks
 * for itself and a tooltip would only cover its neighbours.
 */
export function IconButton({
  label,
  icon,
  className,
  tooltip = true,
  ...props
}: Omit<ButtonProps, 'children' | 'aria-label'> & {
  label: string
  icon: ReactNode
  tooltip?: boolean
}) {
  const anchor = `--tip-${useId().replace(/[^\w-]/g, '')}`
  const tip = useRef<HTMLSpanElement>(null)
  const hideTimer = useRef<number>(undefined)

  const open = useRef(false)

  // `force` makes these no-ops when the tooltip is already in that state. jsdom has no popover API.
  const show = () => {
    window.clearTimeout(hideTimer.current)
    open.current = true
    try {
      tip.current?.togglePopover?.(true)
    } catch {
      // Focus can land here while another popover is still hiding, such as a row menu handing
      // focus back to its trigger; the browser refuses to show one mid-toggle, so retry once that
      // has finished, unless the tooltip was dismissed meanwhile.
      queueMicrotask(() => {
        if (open.current) tip.current?.togglePopover?.(true)
      })
    }
  }
  const hide = () => {
    window.clearTimeout(hideTimer.current)
    tip.current?.togglePopover?.(false)
    open.current = false
  }
  // A short grace period lets the pointer cross the gap onto the tooltip.
  const hideSoon = () => {
    window.clearTimeout(hideTimer.current)
    hideTimer.current = window.setTimeout(hide, 120)
  }

  useEffect(() => () => window.clearTimeout(hideTimer.current), [])

  if (!tooltip) return <Button aria-label={label} icon={icon} className={className} {...props} />

  return (
    <>
      <Button
        aria-label={label}
        icon={icon}
        className={className}
        style={{ anchorName: anchor }}
        onPointerEnter={show}
        onPointerLeave={hideSoon}
        onFocus={show}
        onBlur={hide}
        onKeyDown={(event) => {
          if (event.key === 'Escape' && open.current) {
            event.stopPropagation()
            hide()
          }
        }}
        {...props}
      />
      <span
        ref={tip}
        popover="manual"
        aria-hidden
        onPointerEnter={show}
        onPointerLeave={hideSoon}
        className="icon-tip m-0 rounded-xs border border-border-strong bg-raised px-2 py-1 text-xs whitespace-nowrap text-foreground"
        style={{ positionAnchor: anchor }}
      >
        {label}
      </span>
    </>
  )
}
