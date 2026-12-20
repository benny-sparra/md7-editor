import { useEffect, useRef, useState, type ReactNode } from 'react'

import { cn } from '@/lib/utils'

/**
 * Slides open under what it belongs to, pushing down what follows, and shut again. Its content is
 * there only while it's open or still closing. With reduced motion it opens and shuts at once.
 */
export function Drawer({ id, open, children }: { id: string; open: boolean; children: ReactNode }) {
  const root = useRef<HTMLDivElement>(null)
  const [mounted, setMounted] = useState(open)
  if (open && !mounted) setMounted(true)

  useEffect(() => {
    if (open) return
    let current = true
    // jsdom has no animations.
    const sliding = root.current?.getAnimations?.() ?? []
    if (sliding.length === 0) setMounted(false)
    // Opened again before it has shut, its transition is cancelled and the content stays.
    else {
      void Promise.allSettled(sliding.map(({ finished }) => finished)).then(() => {
        if (current) setMounted(false)
      })
    }
    return () => {
      current = false
    }
  }, [open])

  const pace = open
    ? 'duration-[650ms] ease-[cubic-bezier(0.32,0.72,0,1)]'
    : 'duration-[420ms] ease-[cubic-bezier(0.4,0,0.2,1)]'
  return (
    <div
      ref={root}
      id={id}
      inert={!open}
      className={cn(
        'grid transition-[grid-template-rows] motion-reduce:transition-none',
        pace,
        open ? 'grid-rows-[1fr]' : 'grid-rows-[0fr]',
      )}
    >
      <div className="min-h-0 overflow-clip">
        <div
          className={cn(
            'transition-[opacity,translate] motion-reduce:transition-none',
            pace,
            open ? 'translate-y-0 opacity-100' : '-translate-y-6 opacity-0',
          )}
        >
          {mounted && children}
        </div>
      </div>
    </div>
  )
}
