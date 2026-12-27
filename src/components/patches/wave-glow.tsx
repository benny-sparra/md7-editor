import type { Ref } from 'react'

/** The halo's strokes, widest first: `[width, opacity]`. Cheaper to redraw than a blur. */
const HALO = [
  [13, 0.1],
  [8, 0.16],
  [4, 0.3],
] as const

/**
 * A soft halo along a wave that brightens with the sound (`useSoundLevel`), drawn in the svg's own
 * stroke. Give it the wave's `d`, or set that on each of its paths through `ref`.
 */
export function WaveGlow({ d, ref }: { d?: string; ref?: Ref<SVGGElement> }) {
  return (
    <g ref={ref} data-wave-glow className="opacity-[calc(var(--heard,0)*0.94)]">
      {HALO.map(([width, opacity]) => (
        <path
          key={width}
          d={d}
          strokeWidth={width}
          opacity={opacity}
          strokeLinejoin="round"
          vectorEffect="non-scaling-stroke"
        />
      ))}
    </g>
  )
}
