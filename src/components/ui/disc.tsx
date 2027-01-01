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

function Svg({
  size = 16,
  className,
  children,
  ...props
}: IconProps & Pick<SVGProps<SVGSVGElement>, 'strokeLinecap'> & { children: ReactNode }) {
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
 * states; `slow` turns it at a third of that, for a calm live link; `muted` greys the tick too, for
 * something switched off or absent.
 */
export function DiscIcon({
  turning = false,
  muted = false,
  slow = false,
  className,
  ...props
}: IconProps & { turning?: boolean; slow?: boolean; muted?: boolean }) {
  return (
    <Svg
      className={cn(
        turning && (slow ? 'motion-safe:animate-platter-slow' : 'motion-safe:animate-platter'),
        className,
      )}
      {...props}
    >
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

/**
 * The left disc as a selector knob: a ring whose tick, kept inside the rim like the MD-7's
 * platter, points at detent `position` of `detents` (the first at 12 o'clock, then clockwise).
 * All in `currentColor`. Decoration: whatever it marks must also be said in text.
 */
export function DetentKnob({
  position,
  detents = 4,
  ...props
}: IconProps & { position: number; detents?: number }) {
  return (
    <Svg {...props}>
      <circle cx="12" cy="12" r="9" />
      <line {...TICK} transform={`rotate(${position * (360 / detents)} 12 12)`} />
    </Svg>
  )
}

// A knob's sweep: 270° from 7:30 round to 4:30, as on a pot.
const SWEEP = 270

/**
 * A fraction as a knob's sweep: a faint track from 7:30 round to 4:30 and an arc in `currentColor`
 * filling it clockwise. Decoration: the value it shows must also be said in text.
 */
export function SweepGauge({ value, ...props }: IconProps & { value: number }) {
  const turn = Math.min(Math.max(value, 0), 1)
  const arc = { cx: 12, cy: 12, r: 10, pathLength: 360, transform: 'rotate(135 12 12)' }
  return (
    <Svg strokeLinecap="butt" {...props}>
      <circle {...arc} strokeDasharray={`${SWEEP} 360`} className="stroke-border-strong" />
      {turn > 0 && <circle {...arc} strokeDasharray={`${SWEEP * turn} 360`} />}
    </Svg>
  )
}

/**
 * A count out of a fixed number as one of the MD-7's wheels: an arc in `currentColor` runs clockwise
 * from 12 o'clock round the rim, and the wheel's tick marks where it ends. Decoration: the value it
 * shows must also be said in text.
 */
export function WheelGauge({ value, ...props }: IconProps & { value: number }) {
  const turn = Math.min(Math.max(value, 0), 1)
  const rim = { cx: 12, cy: 12, r: 11, pathLength: 360, strokeWidth: 1 }
  return (
    <Svg strokeLinecap="butt" {...props}>
      <circle {...rim} className="fill-well stroke-border-strong" />
      {turn > 0 && (
        <circle {...rim} strokeDasharray={`${360 * turn} 360`} transform="rotate(-90 12 12)" />
      )}
      <line
        x1="12"
        y1="3.6"
        x2="12"
        y2="1.7"
        strokeWidth={1}
        strokeLinecap="round"
        transform={`rotate(${turn * 360} 12 12)`}
      />
    </Svg>
  )
}

/**
 * A round play button's platter while its sound plays: one ink tick on the rim that turns at the
 * MD-7's 33⅓ RPM in place of the play mark, like the discs on the device. Still under reduced motion.
 * Sits inside a `relative` button.
 */
export function PlatterSpin() {
  return (
    <span aria-hidden className="pointer-events-none absolute inset-0 motion-safe:animate-platter">
      <span className="absolute top-[3px] left-1/2 h-1.5 w-0.5 -translate-x-1/2 rounded-full bg-on-accent" />
    </span>
  )
}
