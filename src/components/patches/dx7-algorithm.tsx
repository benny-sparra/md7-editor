/** A DX7 voice's algorithm, as a diagram and in words, for `dx7-editor.tsx`. */
import type { TFunction } from 'i18next'

import { dx7Algorithms, getDx7OperatorRole, type Dx7Routing } from '@/lib/patches/dx7-algorithms'
import {
  DIAGRAM_GRID,
  algorithmViewBox,
  feedbackPath,
  linkPath,
  nodeX,
  nodeY,
} from '@/lib/patches/dx7-algorithm-layout'
import type { Dx7Frequency } from '@/lib/patches/dx7-view'
import { formatNumber } from '@/components/format'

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

/** The algorithm as the DX7 prints it, each box carrying its operator's frequency. */
export function AlgorithmDiagram({
  algorithm,
  label,
  frequencies,
}: {
  algorithm: number
  label: string
  frequencies: readonly string[]
}) {
  const operators = dx7Algorithms[algorithm - 1]
  const { halfHeight, halfWidth } = DIAGRAM_GRID
  return (
    <svg
      role="img"
      aria-label={label}
      className="h-48 w-80 max-w-full self-center overflow-visible"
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
        const tone = carrier ? 'var(--color-glow)' : 'var(--color-foreground)'
        const x = nodeX(operator)
        const y = nodeY(operator)
        const frequency = frequencies[operator.id - 1]
        return (
          <g key={operator.id} aria-hidden>
            <rect
              x={x - halfWidth}
              y={y - halfHeight}
              width={halfWidth * 2}
              height={halfHeight * 2}
              rx={1.5}
              fill="var(--color-well)"
              stroke={tone}
              strokeWidth={carrier ? 1.8 : 1.2}
            />
            <text
              x={x}
              y={y - 0.8}
              fill={tone}
              fontSize={8}
              textAnchor="middle"
              className="font-mono"
            >
              {operator.id}
            </text>
            <text
              x={x}
              y={y + 6.6}
              fill={tone}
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
          </g>
        )
      })}
    </svg>
  )
}
