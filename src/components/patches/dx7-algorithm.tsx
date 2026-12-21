/**
 * A DX7 voice's algorithm for `dx7-editor.tsx`: as a diagram, in words, as a map to pick an
 * operator from, and the picker that changes it.
 */
import type { TFunction } from 'i18next'
import { ChevronDown } from 'lucide-react'
import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react'
import { useTranslation } from 'react-i18next'

import { dx7Algorithms, getDx7OperatorRole, type Dx7Routing } from '@/lib/patches/dx7-algorithms'
import {
  ALGORITHM_ASPECT,
  DIAGRAM_GRID,
  algorithmBoxes,
  algorithmViewBox,
  feedbackPath,
  linkPath,
  nodeX,
  nodeY,
} from '@/lib/patches/dx7-algorithm-layout'
import type { Dx7Frequency } from '@/lib/patches/dx7-view'
import { cn } from '@/lib/utils'
import { formatNumber } from '@/components/format'
import { Button } from '@/components/ui/controls'

const KEY = 'patches.dx7'

export function frequencyText(
  t: TFunction,
  frequency: Dx7Frequency,
  locale: string,
  compact = false,
) {
  if (frequency.mode === 'ratio') {
    const ratio = formatNumber(frequency.ratio, locale, 2)
    return compact ? ratio : t(`${KEY}.ratio`, { value: ratio })
  }
  const { hz } = frequency
  const value = formatNumber(hz, locale, hz >= 1000 ? 0 : hz >= 10 ? 1 : 2)
  return compact ? `${value}Hz` : t('units.hz', { value })
}

const list = (locale: string, numbers: readonly number[]) =>
  new Intl.ListFormat(locale, { type: 'conjunction' }).format(numbers.map(String))

/** The algorithm in words, for readers who can't see the diagram. */
export function describeRouting(
  t: TFunction,
  algorithm: number,
  routing: Dx7Routing,
  locale: string,
) {
  const targets = new Map<number, number[]>()
  routing.modulators.forEach((modulators, index) => {
    for (const from of modulators) targets.set(from, [...(targets.get(from) ?? []), index + 1])
  })
  const { from, to } = routing.feedback
  return [
    t(`${KEY}.routing.algorithm`, { number: algorithm }),
    t(`${KEY}.routing.carriers`, {
      count: routing.carriers.length,
      operators: list(locale, routing.carriers),
    }),
    ...[...targets.keys()]
      .sort((a, b) => a - b)
      .map((op) =>
        t(`${KEY}.routing.modulates`, { from: op, to: list(locale, targets.get(op) ?? []) }),
      ),
    from === to
      ? t(`${KEY}.routing.feedbackSelf`, { operator: from })
      : t(`${KEY}.routing.feedbackLoop`, { from, to }),
  ].join(' ')
}

/**
 * The algorithm as the DX7 prints it, filling the width it's given. Each box carries its operator's
 * number, and its frequency where `frequencies` are given.
 */
function AlgorithmDiagram({
  algorithm,
  label,
  frequencies,
  selected,
}: {
  algorithm: number
  /** The routing in words. Without it the drawing is decoration. */
  label?: string
  frequencies?: readonly string[]
  /** The operator being edited, 1 to 6, whose box is filled. */
  selected?: number
}) {
  const operators = dx7Algorithms[algorithm - 1]
  const { halfHeight, halfWidth } = DIAGRAM_GRID
  return (
    <svg
      {...(label === undefined ? { 'aria-hidden': true } : { role: 'img', 'aria-label': label })}
      className="block w-full overflow-visible"
      style={{ aspectRatio: ALGORITHM_ASPECT }}
      viewBox={algorithmViewBox(operators)}
    >
      <g
        aria-hidden
        fill="none"
        stroke="var(--color-muted-foreground)"
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth={1.4}
      >
        {operators.map((operator) => (
          <path key={`link-${operator.id}`} d={linkPath(operator)} />
        ))}
        {operators.map((operator) => {
          const path = feedbackPath(operator)
          return path ? <path key={`feedback-${operator.id}`} d={path} /> : null
        })}
      </g>
      {operators.map((operator) => {
        const carrier = getDx7OperatorRole(operator) === 'carrier'
        const filled = operator.id === selected
        const ink = filled ? 'var(--color-background)' : 'var(--color-heading)'
        const x = nodeX(operator)
        const y = nodeY(operator)
        const frequency = frequencies?.[operator.id - 1]
        return (
          <g key={operator.id} aria-hidden>
            <rect
              x={x - halfWidth}
              y={y - halfHeight}
              width={halfWidth * 2}
              height={halfHeight * 2}
              rx={1.5}
              fill={filled ? 'var(--color-heading)' : 'var(--color-well)'}
              stroke={carrier ? 'var(--color-glow)' : 'var(--color-muted-foreground)'}
              strokeWidth={carrier ? 1.8 : 1.2}
            />
            <text
              x={x}
              y={frequency === undefined ? y + 3.5 : y - 0.8}
              fill={ink}
              fontSize={frequency === undefined ? 10 : 8}
              textAnchor="middle"
              className="font-display font-bold"
            >
              {operator.id}
            </text>
            {frequency !== undefined && (
              <text
                x={x}
                y={y + 6.6}
                fill={ink}
                fontSize={6}
                textAnchor="middle"
                className="font-mono"
                // A long fixed frequency narrows to fit the box.
                {...(frequency.length > 5
                  ? { textLength: halfWidth * 2 - 3, lengthAdjust: 'spacingAndGlyphs' }
                  : {})}
              >
                {frequency}
              </text>
            )}
          </g>
        )
      })}
    </svg>
  )
}

/**
 * The algorithm with its operators' boxes as tabs, to pick the one to edit: one tab stop, moved in
 * number order with the arrow keys, `Home` and `End`. The caller renders the panel with
 * `id={`${idBase}-${operator}-panel`}` and `aria-labelledby={`${idBase}-${operator}`}`.
 */
export function AlgorithmMap({
  algorithm,
  label,
  frequencies,
  selected,
  idBase,
  onSelect,
}: {
  algorithm: number
  label: string
  frequencies: readonly string[]
  selected: number
  idBase: string
  onSelect: (operator: number) => void
}) {
  const { t } = useTranslation()
  const boxes = algorithmBoxes(dx7Algorithms[algorithm - 1])

  const onKeyDown = (event: KeyboardEvent) => {
    const to = {
      ArrowLeft: selected === 1 ? 6 : selected - 1,
      ArrowUp: selected === 1 ? 6 : selected - 1,
      ArrowRight: selected === 6 ? 1 : selected + 1,
      ArrowDown: selected === 6 ? 1 : selected + 1,
      Home: 1,
      End: 6,
    }[event.key]
    if (to === undefined) return
    event.preventDefault()
    onSelect(to)
    document.getElementById(`${idBase}-${to}`)?.focus()
  }

  return (
    <div className="relative">
      <AlgorithmDiagram
        algorithm={algorithm}
        label={label}
        frequencies={frequencies}
        selected={selected}
      />
      <div
        role="tablist"
        aria-label={t(`${KEY}.operators`)}
        tabIndex={-1}
        onKeyDown={onKeyDown}
        className="absolute inset-0"
      >
        {boxes.map(({ left, top, width, height }, index) => {
          const operator = index + 1
          return (
            <button
              key={operator}
              type="button"
              role="tab"
              id={`${idBase}-${operator}`}
              aria-label={t(`${KEY}.operatorTab`, { number: operator })}
              aria-selected={operator === selected}
              aria-controls={`${idBase}-${operator}-panel`}
              tabIndex={operator === selected ? 0 : -1}
              onClick={() => onSelect(operator)}
              style={{
                left: `${left}%`,
                top: `${top}%`,
                width: `${width}%`,
                height: `${height}%`,
              }}
              className="absolute rounded-xs hover:bg-heading/15"
            />
          )
        })}
      </div>
    </div>
  )
}

/** The native popover gives light dismiss, Escape and focus return; jsdom lacks it. */
const POPOVER = typeof HTMLElement !== 'undefined' && 'showPopover' in HTMLElement.prototype

/**
 * A button that drops down the 32 algorithms, each drawn. They're radio buttons, so one tab stop
 * moved with the arrow keys, `Home` and `End`. Moving chooses, to hear each one; a click or Enter
 * chooses and closes.
 */
export function AlgorithmPicker({
  algorithm,
  onChange,
}: {
  algorithm: number
  onChange: (algorithm: number) => void
}) {
  const { t } = useTranslation()
  const id = useId()
  const [open, setOpen] = useState(false)
  const popup = useRef<HTMLDivElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)

  const close = () => {
    if (POPOVER) popup.current?.hidePopover()
    else setOpen(false)
    trigger.current?.focus()
  }
  // The choices are there only while it's open, so focus waits for them.
  useEffect(() => {
    if (open) popup.current?.querySelector<HTMLInputElement>('input:checked')?.focus()
  }, [open])

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    const to = { Home: 1, End: dx7Algorithms.length }[event.key]
    if (to !== undefined) {
      event.preventDefault()
      popup.current?.querySelector<HTMLInputElement>(`input[value="${to}"]`)?.focus()
      onChange(to)
    } else if (event.key === 'Enter' || (event.key === 'Escape' && !POPOVER)) {
      event.preventDefault()
      close()
    }
  }

  return (
    <>
      <Button
        ref={trigger}
        size="sm"
        aria-label={t(`${KEY}.changeAlgorithm`)}
        aria-expanded={open}
        aria-controls={id}
        popoverTarget={POPOVER ? id : undefined}
        onClick={POPOVER ? undefined : () => setOpen(!open)}
      >
        {t(`${KEY}.change`)}
        <ChevronDown size={14} aria-hidden />
      </Button>
      <div
        ref={popup}
        id={id}
        popover={POPOVER ? 'auto' : undefined}
        hidden={!POPOVER && !open}
        onToggle={(event) => setOpen(event.newState === 'open')}
        className="algorithm-picker m-0 max-h-[80vh] w-176 max-w-[calc(100vw-1rem)] overflow-y-auto rounded-sm border border-border-strong bg-raised p-2 text-foreground"
      >
        {open && (
          <div
            role="radiogroup"
            aria-label={t(`${KEY}.algorithm`)}
            className="grid grid-cols-4 gap-1 sm:grid-cols-8"
          >
            {dx7Algorithms.map((_, index) => {
              const number = index + 1
              return (
                <label
                  key={number}
                  className={cn(
                    'relative flex flex-col items-center gap-1 rounded-xs border bg-well p-1.5 font-display text-xs font-semibold text-heading has-focus-visible:outline-2 has-focus-visible:outline-glow',
                    number === algorithm ? 'border-glow' : 'border-border hover:border-field-edge',
                  )}
                >
                  <input
                    type="radio"
                    name={`${id}-algorithm`}
                    value={number}
                    checked={number === algorithm}
                    onChange={() => onChange(number)}
                    // A click made by the arrow keys has no press behind it.
                    onClick={(event) => {
                      if (event.detail > 0) close()
                    }}
                    onKeyDown={onKeyDown}
                    className="absolute inset-0 cursor-pointer opacity-0"
                  />
                  <AlgorithmDiagram algorithm={number} />
                  {number}
                </label>
              )
            })}
          </div>
        )}
      </div>
    </>
  )
}
