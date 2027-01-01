/**
 * The MD-7 drawn as a keyline diagram, so it matches none of the device's colourways: an outlined
 * body with its two large discs, the speaker slots at either edge, three AUX buttons between the
 * discs, and the key bed: the accidentals and the colour screen on top, the white keys and the Fn
 * key below. Drawn in CSS from the device's layout. The discs, buttons and Fn key are decoration;
 * the keys come from `renderKey`, and `fnKey` puts controls where the Fn key is. `highlight` picks one of the controls out, for the guide.
 */
import type { ReactNode } from 'react'

import type { GuideControl } from '@/lib/screen/guide'
import { cn } from '@/lib/utils'
import { KeyBed } from '@/components/kit/key-bed'

/** The controls the drawing can pick out; the keys are the caller's. */
type Md7Control = Exclude<GuideControl, 'keys'>

/** Picks out a disc or the Fn key. */
const HIGHLIGHT = 'bg-accent/30 outline-4 outline-offset-2 outline-accent'

interface Md7DeviceProps {
  label: string
  navigable?: boolean
  renderKey: (key: number, black: boolean) => ReactNode
  /** What the colour screen shows. */
  screen?: ReactNode
  /** Controls in the Fn key's place. */
  fnKey?: ReactNode
  /** Draw the discs and AUX buttons above the keys. */
  controls?: boolean
  highlight?: Md7Control
  /** No outlined body, for keys inside a box of their own. */
  bare?: boolean
  /** Less room round the keys. */
  compact?: boolean
  className?: string
}

export function Md7Device({
  label,
  navigable,
  renderKey,
  screen,
  fnKey,
  controls = true,
  highlight,
  bare = false,
  compact = false,
  className,
}: Md7DeviceProps) {
  return (
    <div
      className={cn('rounded-sm', compact ? 'p-2' : 'p-3 sm:p-4', !bare && 'md7-body', className)}
    >
      {controls && (
        <div aria-hidden className="relative mb-4 flex items-center justify-between px-[5%]">
          <span className="absolute top-1/2 left-[1.5%] h-[30%] w-[3px] -translate-y-1/2 md7-slot" />
          <span className="absolute top-1/2 right-[1.5%] h-[30%] w-[3px] -translate-y-1/2 md7-slot" />
          <div className={cn('md7-disc aspect-square w-[37%]', highlight === 'm0' && HIGHLIGHT)} />
          <div className="flex shrink-0 gap-2 self-end sm:gap-3">
            {(['aux1', 'aux2', 'aux3'] as const).map((aux) => (
              <span
                key={aux}
                className={cn(
                  'block size-4 shrink-0 md7-aux sm:size-5',
                  highlight === aux && 'bg-accent outline-2 outline-offset-2 outline-accent',
                )}
              />
            ))}
          </div>
          <div className={cn('md7-disc aspect-square w-[37%]', highlight === 'm1' && HIGHLIGHT)} />
        </div>
      )}
      <KeyBed
        label={label}
        navigable={navigable}
        renderKey={renderKey}
        fnKey={
          fnKey ?? (
            <span
              aria-hidden
              className={cn('block w-full key-cap-clear', highlight === 'fn' && HIGHLIGHT)}
            />
          )
        }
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

/** Outlines a key cap in its octave's colour, lit or not. */
export function keyOctaveEdgeClass(octave: number) {
  return `${OCTAVE_CLASS[octave] ?? OCTAVE_CLASS[0]} border-2 border-(--key-lit)`
}

/**
 * Class names for a key cap in a given state: lit while it plays, in the colour of the octave it
 * plays in, and dashed when nothing is on it. Every cap with something on it has the key's dish,
 * unless it's too short for one (`flat`).
 */
export function keyCapClass(black: boolean, lit: boolean, empty = false, octave = 0, flat = false) {
  if (empty && !lit) return 'key-cap-empty'
  return cn(
    lit
      ? `key-cap-lit ${OCTAVE_CLASS[octave] ?? OCTAVE_CLASS[0]}`
      : black
        ? 'key-cap-dark'
        : 'key-cap',
    !flat && 'key-dish',
  )
}
