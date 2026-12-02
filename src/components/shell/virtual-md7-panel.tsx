/**
 * The emulator's on-screen MD-7: a floating window you can drag by its title bar, with 13 keys that
 * send what the real key bed sends at a fixed velocity on
 * the device's channel. Only shown on the emulated device.
 */
import { useRef, useState, type KeyboardEvent } from 'react'
import { useTranslation } from 'react-i18next'

import { KIT_FIRST_NOTE } from '@/lib/card/types'
import type { VirtualMd7 } from '@/lib/midi/midi-access'
import { cn } from '@/lib/utils'
import { Md7Device, keyCapClass } from '@/components/device/md7-device'
import { kitKeyName } from '@/components/messages'
import { FloatingWindow } from './floating-window'

/** Every key strikes at this velocity, as the device's default does. */
const VELOCITY = 100

export function VirtualMd7Panel({ md7, onClose }: { md7: VirtualMd7; onClose: () => void }) {
  const { t } = useTranslation()
  const [down, setDown] = useState<ReadonlySet<number>>(new Set())
  const [last, setLast] = useState<number | null>(null)
  const held = useRef(new Set<number>())

  const press = (key: number) => {
    if (held.current.has(key)) return
    held.current.add(key)
    setDown(new Set(held.current))
    setLast(key)
    md7.press(KIT_FIRST_NOTE + key, VELOCITY)
  }
  const release = (key: number) => {
    if (!held.current.delete(key)) return
    setDown(new Set(held.current))
    md7.release(KIT_FIRST_NOTE + key)
  }
  const onKey = (key: number, event: KeyboardEvent, isDown: boolean) => {
    if (event.key !== ' ' && event.key !== 'Enter') return
    event.preventDefault()
    if (isDown && !event.repeat) press(key)
    if (!isDown) release(key)
  }

  return (
    <FloatingWindow
      title={t('emulator.panel')}
      closeLabel={t('emulator.close')}
      onClose={onClose}
      padPage
      width="w-[min(30rem,calc(100vw-1rem))]"
      placement="right-2 bottom-20 sm:right-6"
    >
      <div className="flex flex-col gap-3 p-3">
        <Md7Device
          navigable
          label={t('emulator.keys')}
          screen={
            <>
              <span className="truncate">
                {last === null ? t('emulator.screenIdle') : kitKeyName(last)}
              </span>
              <span className="hidden truncate text-glow/70 sm:block">
                {t('emulator.screenStatus', { channel: md7.channel, velocity: VELOCITY })}
              </span>
            </>
          }
          renderKey={(key, black) => (
            <button
              type="button"
              data-key={key}
              aria-label={t('emulator.key', { note: kitKeyName(key) })}
              aria-pressed={down.has(key)}
              onPointerDown={(event) => {
                event.currentTarget.setPointerCapture?.(event.pointerId)
                press(key)
              }}
              onPointerUp={() => release(key)}
              onPointerCancel={() => release(key)}
              onKeyDown={(event) => onKey(key, event, true)}
              onKeyUp={(event) => onKey(key, event, false)}
              onBlur={() => release(key)}
              className={cn(
                'flex w-full touch-none items-end justify-center pb-1 text-[10px] font-medium select-none',
                black ? 'h-9' : 'h-12',
                keyCapClass(black, down.has(key)),
              )}
            >
              {kitKeyName(key)}
            </button>
          )}
        />
      </div>
    </FloatingWindow>
  )
}
