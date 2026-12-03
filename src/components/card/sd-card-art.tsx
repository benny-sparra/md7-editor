/** An SD card's outline in a few strokes: clipped corner and three contacts. Decoration only. */
import { cn } from '@/lib/utils'

export function SdCardArt({ className }: { className?: string }) {
  return (
    <svg
      aria-hidden
      viewBox="0 0 52 68"
      fill="none"
      stroke="currentColor"
      strokeWidth={2.5}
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
