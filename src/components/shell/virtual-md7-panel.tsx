/**
 * The emulator's on-screen MD-7: a floating window you can drag by its title bar, with 13 keys that
 * send what the real key bed sends, plus its channel, velocity and cable. Only shown on the
 * emulated device.
 */
import { GripHorizontal, Plug, Unplug, X } from 'lucide-react'
import {
  useEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent,
  type RefObject,
} from 'react'
import { useTranslation } from 'react-i18next'

import { KIT_FIRST_NOTE } from '@/lib/card/types'
import type { VirtualMd7 } from '@/lib/midi/midi-access'
import { cn } from '@/lib/utils'
import { Md7Device, keyCapClass } from '@/components/device/md7-device'
import { kitKeyName } from '@/components/messages'
import { Button, inputClass } from '@/components/ui/controls'

/** The virtual MD-7 is an object with a settable channel, like the device's MIDI page. */
function setDeviceChannel(md7: VirtualMd7, channel: number) {
  md7.channel = channel
}

/** Keeps the window's title bar on screen. */
const MARGIN = 8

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

/**
 * Publishes the window's height as `--device-pad`, so the page leaves room at the bottom and
 * everything can be scrolled out from under the floating window.
 */
function usePagePadding(ref: RefObject<HTMLElement | null>) {
  useEffect(() => {
    const element = ref.current
    if (!element || typeof ResizeObserver === 'undefined') return
    const root = document.documentElement
    const observer = new ResizeObserver(() => {
      root.style.setProperty('--device-pad', `${element.offsetHeight + 24}px`)
    })
    observer.observe(element)
    return () => {
      observer.disconnect()
      root.style.removeProperty('--device-pad')
    }
  }, [ref])
}

export function VirtualMd7Panel({ md7, onClose }: { md7: VirtualMd7; onClose: () => void }) {
  const { t } = useTranslation()
  const [velocity, setVelocity] = useState(100)
  const [channel, setChannel] = useState(md7.channel)
  const [plugged, setPlugged] = useState(md7.input.state === 'connected')
  const [down, setDown] = useState<ReadonlySet<number>>(new Set())
  const [last, setLast] = useState<number | null>(null)
  const [position, setPosition] = useState<{ left: number; top: number } | null>(null)
  const held = useRef(new Set<number>())
  const windowRef = useRef<HTMLElement>(null)
  const narrow = useNarrow()
  usePagePadding(windowRef)
  const drag = useRef<{ x: number; y: number } | null>(null)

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

  const startDrag = (event: PointerEvent<HTMLDivElement>) => {
    const rect = windowRef.current?.getBoundingClientRect()
    if (!rect) return
    drag.current = { x: event.clientX - rect.left, y: event.clientY - rect.top }
    setPosition({ left: rect.left, top: rect.top })
    event.currentTarget.setPointerCapture?.(event.pointerId)
  }
  const moveDrag = (event: PointerEvent<HTMLDivElement>) => {
    const offset = drag.current
    const rect = windowRef.current?.getBoundingClientRect()
    if (!offset || !rect) return
    setPosition({
      left: Math.min(
        window.innerWidth - rect.width - MARGIN,
        Math.max(MARGIN, event.clientX - offset.x),
      ),
      top: Math.min(window.innerHeight - 48, Math.max(MARGIN, event.clientY - offset.y)),
    })
  }
  const stopDrag = () => {
    drag.current = null
  }

  return (
    <aside
      ref={windowRef}
      aria-label={t('emulator.panel')}
      style={position ? { left: position.left, top: position.top } : undefined}
      className={cn(
        'fixed z-30 max-h-[70vh] w-[min(30rem,calc(100vw-1rem))] overflow-y-auto rounded-sm border border-black/60 bg-surface shadow-[0_18px_40px_rgb(0_0_0/0.55),0_2px_6px_rgb(0_0_0/0.4)]',
        !position && 'right-2 bottom-2 sm:right-6 sm:bottom-6',
      )}
    >
      <div
        onPointerDown={startDrag}
        onPointerMove={moveDrag}
        onPointerUp={stopDrag}
        onPointerCancel={stopDrag}
        className="flex cursor-move touch-none items-center gap-2 border-b border-black/50 metal py-1.5 pr-1.5 pl-3 select-none"
      >
        <span className="flex items-center gap-2" title={t('emulator.drag')}>
          <GripHorizontal size={16} aria-hidden className="text-metal-ink-muted" />
          <h2 className="text-sm text-metal-ink">{t('emulator.panel')}</h2>
        </span>
        <Button
          variant="quietOnMetal"
          className="ml-auto px-1.5"
          aria-label={t('emulator.close')}
          icon={<X size={16} aria-hidden />}
          onPointerDown={(event) => event.stopPropagation()}
          onClick={onClose}
        />
      </div>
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
    </aside>
  )
}
