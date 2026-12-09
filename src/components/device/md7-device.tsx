/**
 * The MD-7 drawn as a keyline diagram, so it matches none of the device's colourways: an outlined
 * body with its two large discs, the speaker slots at either edge, three AUX buttons between the
 * discs, and the key bed: the accidentals and the colour screen on top, the white keys and the Fn
 * key below. Drawn in CSS from the device's layout. The discs, buttons and Fn key are decoration;
 * the keys come from `renderKey`.
 */
import type { ReactNode } from 'react'

import { cn } from '@/lib/utils'
import { KeyBed } from '@/components/kit/key-bed'

interface Md7DeviceProps {
  label: string
  navigable?: boolean
  renderKey: (key: number, black: boolean) => ReactNode
  /** What the colour screen shows. */
  screen?: ReactNode
  /** Draw the discs and AUX buttons above the keys. */
  controls?: boolean
  className?: string
}

export function Md7Device({
  label,
  navigable,
  renderKey,
  screen,
  controls = true,
  className,
}: Md7DeviceProps) {
  return (
    <div className={cn('rounded-sm p-3 md7-body sm:p-4', className)}>
      {controls && (
        <div aria-hidden className="relative mb-4 flex items-center justify-between px-[5%]">
          <span className="absolute top-1/2 left-[1.5%] h-[30%] w-[3px] -translate-y-1/2 md7-slot" />
          <span className="absolute top-1/2 right-[1.5%] h-[30%] w-[3px] -translate-y-1/2 md7-slot" />
          <div className="md7-disc aspect-square w-[37%]" />
          <div className="flex shrink-0 gap-2 self-end sm:gap-3">
            {[0, 1, 2].map((aux) => (
              <span key={aux} className="block size-4 shrink-0 md7-aux sm:size-5" />
            ))}
          </div>
          <div className="md7-disc aspect-square w-[37%]" />
        </div>
      )}
      <KeyBed
        label={label}
        navigable={navigable}
        renderKey={renderKey}
        fnKey={<span className="block w-full key-cap-clear" />}
        screen={
          <div className="flex w-full min-w-0 flex-col justify-center overflow-hidden device-screen px-2 py-1 font-mono text-[11px] leading-tight">
            {screen}
          </div>
        }
      />
    </div>
  )
}

/** A lit key's colour for each octave, as the device lights its keys (ref 05 §2.3). */
const OCTAVE_CLASS: Record<number, string> = {
  [-2]: 'key-octave-down-2',
  [-1]: 'key-octave-down-1',
  0: 'key-octave-0',
  1: 'key-octave-up-1',
  2: 'key-octave-up-2',
}

/**
 * Class names for a key cap in a given state: lit while it plays, in the colour of the octave it
 * plays in, and dashed when nothing is on it. Every cap with something on it has the key's dish.
 */
export function keyCapClass(black: boolean, lit: boolean, empty = false, octave = 0) {
  if (lit) return `key-cap-lit ${OCTAVE_CLASS[octave] ?? OCTAVE_CLASS[0]} key-dish`
  if (empty) return 'key-cap-empty'
  return black ? 'key-cap-dark key-dish' : 'key-cap key-dish'
}
