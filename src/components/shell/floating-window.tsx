/**
 * A window that floats over the screens and drags by its aluminium title bar, like the virtual
 * MD-7 and Sound design. The grille in the title bar is a button that moves it with the arrow keys.
 * Only the body under the title bar scrolls. The last one touched comes to the front.
 */
import { X } from 'lucide-react'
import {
  useEffect,
  useId,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent,
  type ReactNode,
} from 'react'
import { useTranslation } from 'react-i18next'

import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/controls'
import { Grille } from '@/components/ui/grille'

/** Keeps the title bar on screen. */
const MARGIN = 8
/** How far one arrow key press moves a window. */
const STEP = 24
const ARROWS: Record<string, [number, number]> = {
  ArrowLeft: [-STEP, 0],
  ArrowRight: [STEP, 0],
  ArrowUp: [0, -STEP],
  ArrowDown: [0, STEP],
}
/** Windows stack above the page (the z-20 header) in the order they were last touched. */
let topZ = 30

interface FloatingWindowProps {
  title: string
  /** A few words on the window's state, at the end of the title bar. */
  note?: string
  /** An `InfoTip` beside the title, for what is worth reading once. */
  info?: ReactNode
  closeLabel: string
  onClose: () => void
  /** Where the window sits until it is dragged, as Tailwind position utilities. */
  placement: string
  /** Width utilities. */
  width: string
  /** Publish the window's height as `--device-pad`, so the page leaves room under it. */
  padPage?: boolean
  /** Let it take nearly the whole height of the page, for a window with a lot in it. */
  tall?: boolean
  /** Escape closes the window while focus is in it. */
  closeOnEscape?: boolean
  children: ReactNode
}

export function FloatingWindow({
  title,
  note,
  info,
  closeLabel,
  onClose,
  placement,
  width,
  padPage = false,
  tall = false,
  closeOnEscape = false,
  children,
}: FloatingWindowProps) {
  const { t } = useTranslation()
  const [position, setPosition] = useState<{ left: number; top: number } | null>(null)
  const [z, setZ] = useState(() => ++topZ)
  const ref = useRef<HTMLElement>(null)
  const drag = useRef<{ x: number; y: number } | null>(null)
  const moveHintId = useId()
  const transitionId = useId()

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

  // Listeners, as the window itself is no control to hang handlers on.
  useEffect(() => {
    const element = ref.current
    if (!element) return
    // Focus arriving by keyboard brings the window forward, as a pointer does.
    const raise = () => setZ((current) => (current === topZ ? current : ++topZ))
    const escape = (event: globalThis.KeyboardEvent) => {
      if (!closeOnEscape || event.key !== 'Escape' || event.defaultPrevented) return
      // An open note closes first, by itself.
      if (!element.querySelector(':popover-open')) onClose()
    }
    element.addEventListener('focusin', raise)
    element.addEventListener('keydown', escape)
    return () => {
      element.removeEventListener('focusin', raise)
      element.removeEventListener('keydown', escape)
    }
  }, [closeOnEscape, onClose])

  const startDrag = (event: PointerEvent<HTMLDivElement>) => {
    const rect = ref.current?.getBoundingClientRect()
    if (!rect) return
    drag.current = { x: event.clientX - rect.left, y: event.clientY - rect.top }
    setPosition({ left: rect.left, top: rect.top })
    event.currentTarget.setPointerCapture?.(event.pointerId)
  }
  const moveTo = (left: number, top: number, wide: number) =>
    setPosition({
      left: Math.min(window.innerWidth - wide - MARGIN, Math.max(MARGIN, left)),
      top: Math.min(window.innerHeight - 96, Math.max(MARGIN, top)),
    })
  const moveDrag = (event: PointerEvent<HTMLDivElement>) => {
    const offset = drag.current
    const rect = ref.current?.getBoundingClientRect()
    if (!offset || !rect) return
    moveTo(event.clientX - offset.x, event.clientY - offset.y, rect.width)
  }
  const nudge = (event: KeyboardEvent) => {
    const by = ARROWS[event.key]
    const rect = ref.current?.getBoundingClientRect()
    if (!by || !rect) return
    // Or the page would scroll.
    event.preventDefault()
    moveTo(rect.left + by[0], rect.top + by[1], rect.width)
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
      style={{
        zIndex: z,
        // Keeps the window over what moves beneath it in a view transition.
        viewTransitionName: `window-${transitionId.replace(/\W/g, '')}`,
        ...(position ? { left: position.left, top: position.top } : {}),
      }}
      className={cn(
        'fixed flex flex-col overflow-hidden rounded-sm border border-accent bg-surface shadow-[0_18px_40px_rgb(0_0_0/0.55),0_2px_6px_rgb(0_0_0/0.4)]',
        tall ? 'max-h-[calc(100dvh-1rem)] sm:max-h-[calc(100dvh-11rem)]' : 'max-h-[70vh]',
        width,
        !position && placement,
      )}
    >
      <div
        onPointerDown={startDrag}
        onPointerMove={moveDrag}
        onPointerUp={stopDrag}
        onPointerCancel={stopDrag}
        className="flex cursor-move touch-none items-center gap-1 border-b border-border chrome py-1.5 pr-1.5 pl-1.5 select-none"
      >
        <Button
          variant="quietOnChrome"
          className="cursor-move px-1.5"
          aria-label={t('app.moveWindow', { title })}
          aria-describedby={moveHintId}
          title={t('app.moveWindowHint')}
          icon={<Grille slots={2} className="h-3.5" />}
          onKeyDown={nudge}
        />
        <span id={moveHintId} hidden>
          {t('app.moveWindowHint')}
        </span>
        <h2 className="text-sm text-chrome-ink" title={t('app.dragWindow')}>
          {title}
        </h2>
        {/* Pressing the icon or its note doesn't drag the window. */}
        <div
          className="mr-auto flex cursor-auto select-text"
          onPointerDown={(event) => event.stopPropagation()}
        >
          {info}
        </div>
        {note && <p className="min-w-0 truncate pr-1 text-xs text-chrome-ink-muted">{note}</p>}
        <Button
          variant="quietOnChrome"
          className="px-1.5"
          aria-label={closeLabel}
          icon={<X size={16} aria-hidden />}
          onPointerDown={(event) => event.stopPropagation()}
          onClick={onClose}
        />
      </div>
      <div className="relative min-h-0 overflow-y-auto">{children}</div>
    </aside>
  )
}
