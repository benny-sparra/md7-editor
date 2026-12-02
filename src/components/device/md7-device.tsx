/**
 * The MD-7 drawn as an object: a brushed aluminium body with its two discs, three AUX buttons and
 * the two-row key bed with the colour screen. Drawn in CSS from the device's layout, not from any
 * product photo. The discs and buttons are decoration; the keys come from `renderKey`.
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
    <div className={cn('rounded-[14px] metal p-3 sm:p-4', className)}>
      {controls && (
        <div aria-hidden className="mb-4 flex items-center justify-between gap-4 px-1">
          <div className="aspect-square w-[22%] max-w-24 min-w-12 disc" />
          <div className="flex items-center gap-3">
            {[0, 1, 2].map((aux) => (
              <span key={aux} className="flex flex-col items-center gap-1.5">
                <span className="size-1.5 rounded-full bg-glow/70 shadow-[0_0_4px_var(--color-glow)]" />
                <span className="block size-5 key-cap-dark rounded-full! sm:size-6" />
              </span>
            ))}
          </div>
          <div className="aspect-square w-[22%] max-w-24 min-w-12 disc" />
        </div>
      )}
      <KeyBed
        label={label}
        navigable={navigable}
        renderKey={renderKey}
        className="rounded-[8px] bg-metal-ink/85 p-1.5 shadow-[inset_0_2px_4px_rgb(0_0_0/0.6)] sm:p-2"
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
