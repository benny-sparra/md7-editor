/**
 * The MD-7's 13-key bed (docs/v1-spec.md §6): five accidentals on the top row, C–B and C5 below,
 * with the colour screen above the clear Fn key at the right. Laid out on an 18-column grid, two
 * columns per white key. Arrow keys move focus between keys in note order.
 */
import type { KeyboardEvent, ReactNode } from 'react'

import { KIT_KEYS } from '@/lib/card/types'
import { cn } from '@/lib/utils'

const WHITE_KEYS = [0, 2, 4, 5, 7, 9, 11, 12]
/** Grid column where each accidental starts, halfway between its neighbours. */
const BLACK_COLUMNS: Record<number, number> = { 1: 2, 3: 4, 6: 8, 8: 10, 10: 12 }

const isBlackKey = (key: number) => key in BLACK_COLUMNS

function placement(key: number) {
  const black = isBlackKey(key)
  const column = black ? BLACK_COLUMNS[key] : WHITE_KEYS.indexOf(key) * 2 + 1
  return { gridColumn: `${column} / span 2`, gridRow: black ? 1 : 2 }
}

function moveFocus(event: KeyboardEvent<HTMLDivElement>) {
  const step = { ArrowLeft: -1, ArrowRight: 1, Home: -KIT_KEYS, End: KIT_KEYS }[event.key]
  if (step === undefined) return
  const current = (event.target as HTMLElement).closest<HTMLElement>('[data-key]')
  if (!current) return
  const key = Math.min(KIT_KEYS - 1, Math.max(0, Number(current.dataset.key) + step))
  const next = event.currentTarget.querySelector<HTMLElement>(`[data-key="${key}"]`)
  if (!next) return
  event.preventDefault()
  next.focus()
}

/** Where the dark housings sit: one behind C# and D#, one behind F# to the screen, a tray below. */
const HOUSINGS = [
  { gridColumn: '2 / 6', gridRow: 1 },
  { gridColumn: '8 / 19', gridRow: 1 },
  { gridColumn: '1 / 19', gridRow: 2 },
]

interface KeyBedProps {
  label: string
  /** Shown in the top row after A#, where the MD-7 has its colour screen. */
  screen?: ReactNode
  /** Shown after C5, where the MD-7 has its clear Fn key. */
  fnKey?: ReactNode
  /** Draws the dark housings the keys sit in, with this class. */
  housingClass?: string
  /** The keys are controls: arrow keys move between them, as in a toolbar. */
  navigable?: boolean
  /** Renders one key; the element must carry `data-key={key}` to take part in arrow keys. */
  renderKey: (key: number, black: boolean) => ReactNode
  className?: string
}

export function KeyBed({
  label,
  screen,
  fnKey,
  housingClass,
  navigable = false,
  renderKey,
  className,
}: KeyBedProps) {
  const housings = housingClass
    ? HOUSINGS.map((style, index) => (
        <div key={`housing-${index}`} aria-hidden style={style} className={housingClass} />
      ))
    : []
  const keys = Array.from({ length: KIT_KEYS }, (_, key) => (
    <div key={key} style={placement(key)} className="flex min-w-0">
      {renderKey(key, isBlackKey(key))}
    </div>
  ))
  if (screen) {
    keys.push(
      <div key="screen" style={{ gridColumn: '14 / span 5', gridRow: 1 }} className="flex min-w-0">
        {screen}
      </div>,
    )
  }
  if (fnKey) {
    keys.push(
      <div key="fn" aria-hidden style={{ gridColumn: '17 / span 2', gridRow: 2 }} className="flex">
        {fnKey}
      </div>,
    )
  }
  const layout = cn('grid grid-cols-18 gap-1.5', className)
  return navigable ? (
    <div role="toolbar" tabIndex={-1} aria-label={label} onKeyDown={moveFocus} className={layout}>
      {housings}
      {keys}
    </div>
  ) : (
    <div role="group" aria-label={label} className={layout}>
      {housings}
      {keys}
    </div>
  )
}
