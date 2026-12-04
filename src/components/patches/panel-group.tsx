/** A named section of a patch's settings panel, headed like the synth's own panel labels. */
import { useId, type ReactNode } from 'react'

import { cn } from '@/lib/utils'

export function PanelGroup({
  title,
  className,
  children,
}: {
  title: string
  className?: string
  children: ReactNode
}) {
  const headingId = useId()
  return (
    <div
      role="group"
      aria-labelledby={headingId}
      className={cn('flex flex-col gap-2 border border-border bg-background p-2', className)}
    >
      <h3
        id={headingId}
        className="font-display text-[10px] tracking-[0.14em] text-muted-foreground uppercase"
      >
        {title}
      </h3>
      {children}
    </div>
  )
}
