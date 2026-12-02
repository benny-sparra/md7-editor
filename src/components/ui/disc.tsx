import type { ReactNode, SVGProps } from 'react'

import { cn } from '@/lib/utils'

/*
 * The MD-7's platter as an icon: an ink ring with one thick signal-orange tick, as in the favicon
 * and the header wireframe. Drawn on Lucide's 24-unit grid with its 2px stroke so it sits beside
 * Lucide icons. The ring takes `currentColor`; the tick stays orange unless the disc is `muted`.
 */

type IconProps = { size?: number; className?: string } & Pick<
  SVGProps<SVGSVGElement>,
  'aria-hidden'
>

const TICK = { x1: 12, y1: 8.7, x2: 12, y2: 5.5, strokeWidth: 2.5 }

function Svg({ size = 16, className, children, ...props }: IconProps & { children: ReactNode }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      aria-hidden
      className={cn('shrink-0', className)}
      {...props}
    >
      {children}
    </svg>
  )
}

/**
 * One platter. `turning` spins it at the MD-7's 33⅓ RPM (it stays still under reduced motion), for busy
 * states and a live link; `muted` greys the tick too, for something switched off or absent.
 */
export function DiscIcon({
  turning = false,
  muted = false,
  className,
  ...props
}: IconProps & { turning?: boolean; muted?: boolean }) {
  return (
    <Svg className={cn(turning && 'motion-safe:animate-platter', className)} {...props}>
      <circle cx="12" cy="12" r="9" />
      <line
        {...TICK}
        transform="rotate(30 12 12)"
        className={muted ? undefined : 'stroke-accent'}
      />
    </Svg>
  )
}

/** Progress as a platter: the ring fills clockwise and the tick rides its leading edge. */
export function DiscProgress({ value, ...props }: IconProps & { value: number }) {
  const turn = Math.min(Math.max(value, 0), 1)
  const circumference = 2 * Math.PI * 9
  return (
    <Svg {...props}>
      <circle cx="12" cy="12" r="9" className="stroke-border-strong" />
      <circle
        cx="12"
        cy="12"
        r="9"
        strokeDasharray={circumference}
        strokeDashoffset={circumference * (1 - turn)}
        transform="rotate(-90 12 12)"
      />
      <line {...TICK} transform={`rotate(${turn * 360} 12 12)`} className="stroke-accent" />
    </Svg>
  )
}

/** Card: the SD card with one platter on it. */
export function CardIcon(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M7 3h10l4 4v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a4 4 0 0 1 4-4Z" />
      <circle cx="12" cy="13" r="4.5" />
      <line x1="12" y1="13" x2="13.8" y2="9.9" strokeWidth={2.5} className="stroke-accent" />
    </Svg>
  )
}

/** Samples: a platter with a groove, like a record holding sound. */
export function SamplesIcon(props: IconProps) {
  return (
    <Svg {...props}>
      <circle cx="12" cy="12" r="9" />
      <circle cx="12" cy="12" r="4.5" strokeWidth={1.5} />
      <line x1="14.6" y1="7.5" x2="16.5" y2="4.2" strokeWidth={2.5} className="stroke-accent" />
    </Svg>
  )
}

/** Kit: four pads as small platters, one lit. */
export function KitIcon(props: IconProps) {
  return (
    <Svg {...props}>
      <g strokeWidth={1.8}>
        <circle cx="7" cy="7" r="4" />
        <circle cx="17" cy="7" r="4" />
        <circle cx="7" cy="17" r="4" />
        <circle cx="17" cy="17" r="4" className="stroke-accent" />
      </g>
    </Svg>
  )
}

/** Patches: the MD-7's two platters, M0 and M1, each at its own angle. */
export function PatchesIcon(props: IconProps) {
  return (
    <Svg {...props}>
      <circle cx="8" cy="12" r="6" />
      <circle cx="17.5" cy="12" r="4.5" />
      <line x1="8" y1="9.8" x2="8" y2="7.3" strokeWidth={2.5} className="stroke-accent" />
      <line x1="19" y1="10.5" x2="20.3" y2="9.2" strokeWidth={2.5} className="stroke-accent" />
    </Svg>
  )
}
