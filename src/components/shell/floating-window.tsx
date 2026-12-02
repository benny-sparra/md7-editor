/**
 * A window that floats over the screens and drags by its aluminium title bar, like the virtual
 * MD-7 and the live monitor. The last one touched comes to the front.
 */
import { GripHorizontal, X } from 'lucide-react'
import { useEffect, useRef, useState, type PointerEvent, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'

import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/controls'

/** Keeps the title bar on screen. */
const MARGIN = 8
/** Windows stack above the page (z-20 header and footer) in the order they were last touched. */
let topZ = 30

interface FloatingWindowProps {
  title: string
  closeLabel: string
  onClose: () => void
  /** Where the window sits until it is dragged, as Tailwind position utilities. */
  placement: string
  /** Width utilities. */
  width: string
  /** Publish the window's height as `--device-pad`, so the page leaves room under it. */
  padPage?: boolean
  children: ReactNode
}

export function FloatingWindow({
  title,
  closeLabel,
  onClose,
  placement,
  width,
  padPage = false,
  children,
}: FloatingWindowProps) {
  const { t } = useTranslation()
  const [position, setPosition] = useState<{ left: number; top: number } | null>(null)
  const [z, setZ] = useState(() => ++topZ)
  const ref = useRef<HTMLElement>(null)
  const drag = useRef<{ x: number; y: number } | null>(null)

  useEffect(() => {
    const element = ref.current
    if (!padPage || !element || typeof ResizeObserver === 'undefined') return
    const root = document.documentElement
    // Only leave room when the page scrolls anyway: a page that fits the window has nothing to
    // scroll clear of the device, and the padding alone would add a scroll bar.
    const update = () => {
      const current = parseFloat(root.style.getPropertyValue('--device-pad')) || 0
      if (root.scrollHeight - current > window.innerHeight) {
        root.style.setProperty('--device-pad', `${element.offsetHeight + 24}px`)
      } else {
        root.style.removeProperty('--device-pad')
      }
    }
    const observer = new ResizeObserver(update)
    observer.observe(element)
    observer.observe(document.body)
    window.addEventListener('resize', update)
    return () => {
      observer.disconnect()
      window.removeEventListener('resize', update)
      root.style.removeProperty('--device-pad')
    }
  }, [padPage])

  const startDrag = (event: PointerEvent<HTMLDivElement>) => {
    const rect = ref.current?.getBoundingClientRect()
    if (!rect) return
    drag.current = { x: event.clientX - rect.left, y: event.clientY - rect.top }
    setPosition({ left: rect.left, top: rect.top })
    event.currentTarget.setPointerCapture?.(event.pointerId)
  }
  const moveDrag = (event: PointerEvent<HTMLDivElement>) => {
    const offset = drag.current
    const rect = ref.current?.getBoundingClientRect()
    if (!offset || !rect) return
    setPosition({
      left: Math.min(
        window.innerWidth - rect.width - MARGIN,
        Math.max(MARGIN, event.clientX - offset.x),
      ),
      top: Math.min(window.innerHeight - 96, Math.max(MARGIN, event.clientY - offset.y)),
    })
  }
  const stopDrag = () => {
    drag.current = null
  }

  return (
    <aside
      ref={ref}
      aria-label={title}
      onPointerDownCapture={() => {
        if (z !== topZ) setZ(++topZ)
      }}
      style={{ zIndex: z, ...(position ? { left: position.left, top: position.top } : {}) }}
      className={cn(
        'fixed max-h-[70vh] overflow-y-auto rounded-sm border border-accent bg-surface shadow-[0_18px_40px_rgb(0_0_0/0.55),0_2px_6px_rgb(0_0_0/0.4)]',
        width,
        !position && placement,
      )}
    >
      <div
        onPointerDown={startDrag}
        onPointerMove={moveDrag}
        onPointerUp={stopDrag}
        onPointerCancel={stopDrag}
        className="sticky top-0 z-10 flex cursor-move touch-none items-center gap-2 border-b border-border chrome py-1.5 pr-1.5 pl-3 select-none"
      >
        <span className="flex items-center gap-2" title={t('app.dragWindow')}>
          <GripHorizontal size={16} aria-hidden className="text-chrome-ink-muted" />
          <h2 className="text-sm text-chrome-ink">{title}</h2>
        </span>
        <Button
          variant="quietOnChrome"
          className="ml-auto px-1.5"
          aria-label={closeLabel}
          icon={<X size={16} aria-hidden />}
          onPointerDown={(event) => event.stopPropagation()}
          onClick={onClose}
        />
      </div>
      {children}
    </aside>
  )
}
