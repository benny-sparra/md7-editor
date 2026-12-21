import type { Ripple } from '@/hooks/use-ripples'
import { cn } from '@/lib/utils'
import { keyOctaveEdgeClass } from './md7-device'

/**
 * The ring a struck key sends out, in the colour of the octave it played in. Decoration. Goes
 * beside the key in a `relative` box of the key's size.
 */
export function KeyRipple({ ripple }: { ripple: Ripple | undefined }) {
  if (!ripple) return null
  return (
    <span
      // A new element for each strike, so the animation starts over.
      key={ripple.count}
      data-ripple
      aria-hidden
      className={cn(
        'pointer-events-none absolute inset-0 z-10 rounded-key opacity-0 outline-1 outline-offset-3 outline-(--key-lit)/50 motion-safe:animate-key-ripple',
        keyOctaveEdgeClass(ripple.octave),
      )}
    />
  )
}
