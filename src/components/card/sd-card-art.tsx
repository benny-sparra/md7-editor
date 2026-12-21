/** An SD card's outline in a few strokes: clipped corner and three contacts. Decoration only. */
import { cn } from '@/lib/utils'

/** Pass a heavier `strokeWidth` when drawing it at icon size, so the line matches Lucide's. */
export function SdCardArt({
  className,
  strokeWidth = 2.5,
}: {
  className?: string
  strokeWidth?: number
}) {
  return (
    <svg
      aria-hidden
      viewBox="0 0 52 68"
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinejoin="round"
      strokeLinecap="round"
      className={cn('shrink-0', className)}
    >
      <path d="M17 3H45a3 3 0 0 1 3 3V62a3 3 0 0 1-3 3H7a3 3 0 0 1-3-3V16Z" />
      {[22, 30, 38].map((x) => (
        <path key={x} d={`M${x} 9v8`} />
      ))}
    </svg>
  )
}
