/** A few keys of a musical keyboard, drawn like a Lucide icon but plainer than its `Piano`. */
export function KeysIcon() {
  return (
    <svg
      aria-hidden
      width={16}
      height={16}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <rect x="3" y="4" width="18" height="16" rx="2" />
      <path d="M9 14v6M15 14v6" />
      <path d="M8 4h2v10H8zM14 4h2v10h-2z" fill="currentColor" />
    </svg>
  )
}
