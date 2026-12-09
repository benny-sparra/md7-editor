/**
 * The grille cut into the MD-7's side: a row of upright slots with round ends, drawn as keylines
 * like the header's side slots. It marks a grip (a window's title bar), stands as a vent in the
 * footer, and lights from the left as a meter. Always decoration: whatever it shows is said in
 * text nearby, so it is hidden from assistive technology.
 */
import { cn } from '@/lib/utils'

const SIZES = {
  sm: { row: 'gap-1', slot: 'w-1' },
  md: { row: 'gap-1.5', slot: 'w-1.5' },
}

export function Grille({
  slots,
  lit = 0,
  size = 'sm',
  className,
}: {
  slots: number
  /** How many slots, from the left, glow in the accent: a meter's reading. */
  lit?: number
  size?: keyof typeof SIZES
  /** Give the row a height; add `justify-between` and a width to spread the slots across it. */
  className?: string
}) {
  return (
    <span aria-hidden className={cn('flex shrink-0', SIZES[size].row, className)}>
      {Array.from({ length: slots }, (_, slot) => (
        <span
          key={slot}
          className={cn(
            'shrink-0 rounded-full border transition-colors',
            SIZES[size].slot,
            slot < lit ? 'border-accent bg-accent' : 'border-field-edge bg-well',
          )}
        />
      ))}
    </span>
  )
}
