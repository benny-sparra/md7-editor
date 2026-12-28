/**
 * An envelope drawn as a line whose corners drag, as in the FM1 Editor & Librarian. It's a second,
 * pointer-only way to set what the knobs beneath it set, so assistive technology skips it.
 */
import { useRef, type PointerEvent } from 'react'

import { cn } from '@/lib/utils'
import type { Dial } from './panel-group'

const WIDTH = 400
const HEIGHT = 180

interface Point {
  x: number
  y: number
}

export function EnvelopeGraph({
  path,
  points,
  baseline = 156,
  height = 'h-28',
  stages,
  behind = [],
  onDrag,
}: {
  /** The line, in a 400 × 180 view box. */
  path: string
  /** The corners that drag, in the same units. */
  points: readonly Point[]
  /** The height of silence, or of unchanged pitch, which the fill reaches to. */
  baseline?: number
  /** A height utility. */
  height?: string
  /** The dial colour of each stage, which ends at the corner of the same number. */
  stages?: readonly Dial[]
  /** Other envelopes' lines, drawn faintly behind to compare with. */
  behind?: readonly string[]
  /** A corner dragged to a new place. */
  onDrag: (point: number, x: number, y: number) => void
}) {
  const box = useRef<HTMLDivElement>(null)
  // Where the corner sat from the pointer when grabbed, so it doesn't jump to the pointer.
  const grab = useRef<(Point & { point: number }) | null>(null)

  const at = (event: PointerEvent): Point | null => {
    const bounds = box.current?.getBoundingClientRect()
    if (!bounds?.width || !bounds.height) return null
    return {
      x: ((event.clientX - bounds.left) / bounds.width) * WIDTH,
      y: ((event.clientY - bounds.top) / bounds.height) * HEIGHT,
    }
  }

  const drop = () => {
    grab.current = null
  }

  const end = points.at(-1)

  return (
    <div aria-hidden data-envelope-graph className="rounded-xs bg-well p-1">
      <div ref={box} className={cn('relative', height)}>
        <svg
          className="absolute inset-0 size-full"
          preserveAspectRatio="none"
          viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
        >
          <line
            x1={0}
            x2={WIDTH}
            y1={baseline}
            y2={baseline}
            stroke="var(--color-border-strong)"
            vectorEffect="non-scaling-stroke"
          />
          {behind.map((line, index) => (
            <path
              key={index}
              d={line}
              fill="none"
              stroke="var(--color-muted-foreground)"
              strokeOpacity={0.4}
              vectorEffect="non-scaling-stroke"
            />
          ))}
          <path
            d={`${path} L ${end?.x ?? WIDTH} ${baseline} L 8 ${baseline} Z`}
            fill="var(--color-glow)"
            fillOpacity={0.12}
          />
          <path
            d={path}
            fill="none"
            stroke="var(--color-glow)"
            strokeLinejoin="round"
            strokeWidth={2}
            vectorEffect="non-scaling-stroke"
          />
          {stages?.map((stage, index) => {
            const from = points[index - 1] ?? { x: 8, y: baseline }
            const to = points[index]
            return (
              <line
                key={stage}
                data-dial={stage}
                x1={from.x}
                y1={from.y}
                x2={to.x}
                y2={to.y}
                stroke="var(--color-glow)"
                strokeLinecap="round"
                strokeWidth={2}
                vectorEffect="non-scaling-stroke"
              />
            )
          })}
        </svg>
        {points.map(({ x, y }, point) => (
          // The square drawn is small, so the area that takes the grab is larger.
          <div
            key={point}
            data-point={point + 1}
            data-dial={stages?.[point]}
            style={{ left: `${(x / WIDTH) * 100}%`, top: `${(y / HEIGHT) * 100}%` }}
            className="absolute flex size-6 -translate-1/2 cursor-grab touch-none items-center justify-center active:cursor-grabbing"
            onPointerDown={(event) => {
              const pointer = at(event)
              if (event.button !== 0 || !pointer) return
              event.preventDefault()
              event.currentTarget.setPointerCapture?.(event.pointerId)
              grab.current = { point, x: x - pointer.x, y: y - pointer.y }
            }}
            onPointerMove={(event) => {
              const pointer = at(event)
              if (grab.current?.point !== point || !pointer) return
              onDrag(point, pointer.x + grab.current.x, pointer.y + grab.current.y)
            }}
            onPointerUp={drop}
            onPointerCancel={drop}
            onLostPointerCapture={drop}
          >
            <span className="size-2.5 border-2 border-glow bg-well" />
          </div>
        ))}
      </div>
    </div>
  )
}
