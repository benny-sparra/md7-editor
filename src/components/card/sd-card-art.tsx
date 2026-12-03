/** An SD card in line art: clipped corner, contacts and write-protect switch. Decoration only. */
import { cn } from '@/lib/utils'

export function SdCardArt({ className }: { className?: string }) {
  return (
    <svg
      aria-hidden
      viewBox="0 0 52 68"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.5}
      strokeLinejoin="round"
      strokeLinecap="round"
      className={cn('shrink-0 text-chrome-ink', className)}
    >
      {/* The body, its top-left corner cut. */}
      <path d="M17 3H45a3 3 0 0 1 3 3V62a3 3 0 0 1-3 3H7a3 3 0 0 1-3-3V16Z" />
      {/* The contacts along the top edge. */}
      {[20, 25, 30, 35, 40].map((x) => (
        <path key={x} d={`M${x} 8v9`} opacity={0.7} />
      ))}
      <path d="M13 13v4" opacity={0.7} />
      {/* The write-protect switch on the left edge. */}
      <path d="M4 26H2v10h2" />
      <path d="M2 28h3" className="text-accent" stroke="currentColor" strokeWidth={2} />
      {/* The label, with the accent stripe the MD-7's own cards carry. */}
      <rect x="10" y="30" width="32" height="28" rx="2" opacity={0.45} />
      <path d="M14 52h16" className="text-accent" stroke="currentColor" strokeWidth={2} />
    </svg>
  )
}
