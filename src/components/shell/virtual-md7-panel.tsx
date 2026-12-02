/**
 * The emulator's on-screen MD-7: a floating window you can drag by its title bar, with 13 keys that
 * send what the real key bed sends, plus its channel, velocity and cable. Only shown on the
 * emulated device.
 */
import { Plug, Unplug } from 'lucide-react'
import { useEffect, useRef, useState, type KeyboardEvent } from 'react'
import { useTranslation } from 'react-i18next'

import { KIT_FIRST_NOTE } from '@/lib/card/types'
import type { VirtualMd7 } from '@/lib/midi/midi-access'
import { cn } from '@/lib/utils'
import { Md7Device, keyCapClass } from '@/components/device/md7-device'
import { kitKeyName } from '@/components/messages'
import { Button, inputClass } from '@/components/ui/controls'
import { FloatingWindow } from './floating-window'

/** The virtual MD-7 is an object with a settable channel, like the device's MIDI page. */
function setDeviceChannel(md7: VirtualMd7, channel: number) {
  md7.channel = channel
}

/** Whether the window is phone-sized, where the device drops its discs to stay small. */
function useNarrow() {
  const query = '(max-width: 639px)'
  const [narrow, setNarrow] = useState(() => window.matchMedia?.(query).matches ?? false)
  useEffect(() => {
    const list = window.matchMedia?.(query)
    if (!list) return
    const onChange = () => setNarrow(list.matches)
    list.addEventListener('change', onChange)
    return () => list.removeEventListener('change', onChange)
  }, [])
  return narrow
}

export function VirtualMd7Panel({ md7, onClose }: { md7: VirtualMd7; onClose: () => void }) {
  const { t } = useTranslation()
  const [velocity, setVelocity] = useState(100)
  const [channel, setChannel] = useState(md7.channel)
  const [plugged, setPlugged] = useState(md7.input.state === 'connected')
  const [down, setDown] = useState<ReadonlySet<number>>(new Set())
  const [last, setLast] = useState<number | null>(null)
  const held = useRef(new Set<number>())
  const narrow = useNarrow()

  const press = (key: number) => {
    if (held.current.has(key)) return
    held.current.add(key)
    setDown(new Set(held.current))
    setLast(key)
    md7.press(KIT_FIRST_NOTE + key, velocity)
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
          controls={!narrow}
          label={t('emulator.keys')}
          screen={
            <>
              <span className="truncate">
                {last === null ? t('emulator.screenIdle') : kitKeyName(last)}
              </span>
              <span className="hidden truncate text-glow/70 sm:block">
                {t('emulator.screenStatus', { channel, velocity })}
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
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
          <label className="flex items-center gap-2 text-muted-foreground">
            {t('emulator.velocityLabel')}
            <input
              type="range"
              min={1}
              max={127}
              value={velocity}
              aria-valuetext={String(velocity)}
              onChange={(event) => setVelocity(Number(event.target.value))}
              className="w-28 accent-glow"
            />
            <span className="w-7 font-mono text-heading">{velocity}</span>
          </label>
          <label className="flex items-center gap-2 text-muted-foreground">
            {t('emulator.channel')}
            <select
              className={inputClass}
              value={channel}
              onChange={(event) => {
                const next = Number(event.target.value)
                setDeviceChannel(md7, next)
                setChannel(next)
              }}
            >
              {Array.from({ length: 16 }, (_, index) => (
                <option key={index} value={index + 1}>
                  {index + 1}
                </option>
              ))}
            </select>
          </label>
          <Button
            className="ml-auto"
            onClick={() => {
              if (plugged) md7.disconnect()
              else md7.reconnect()
              setPlugged(!plugged)
            }}
            icon={plugged ? <Unplug size={16} aria-hidden /> : <Plug size={16} aria-hidden />}
          >
            {plugged ? t('emulator.unplug') : t('emulator.plug')}
          </Button>
        </div>
      </div>
    </FloatingWindow>
  )
}
