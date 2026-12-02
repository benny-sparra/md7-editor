/**
 * The MD-7 drawn as an object: a matte aluminium body with its two large discs, the speaker slots
 * at either edge, three AUX buttons between the discs, and the key bed: smoked accidentals and the
 * colour screen in black housings, white keys and the clear Fn key below. Drawn in CSS from the
 * device's layout. The discs, buttons and Fn key are decoration; the keys come from `renderKey`.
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
    <div className={cn('rounded-[18px] md7-body p-3 sm:p-4', className)}>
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
        housingClass="-m-1 rounded-[7px] md7-housing sm:-m-1.5"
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

/** Class names for a key cap in a given state. */
export function keyCapClass(black: boolean, lit: boolean) {
  if (lit) return 'key-cap-lit'
  return black ? 'key-cap-dark' : 'key-cap'
}
