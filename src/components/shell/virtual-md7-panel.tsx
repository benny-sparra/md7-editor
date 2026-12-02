/**
 * The emulator's on-screen MD-7: 13 keys that send what the real key bed sends, plus its channel,
 * velocity and cable. Only shown on the emulated device.
 */
import { ChevronDown, ChevronUp, Plug, Unplug } from 'lucide-react'
import { useId, useRef, useState, type KeyboardEvent } from 'react'
import { useTranslation } from 'react-i18next'

import { KIT_FIRST_NOTE } from '@/lib/card/types'
import type { VirtualMd7 } from '@/lib/midi/midi-access'
import { cn } from '@/lib/utils'
import { KeyBed } from '@/components/kit/key-bed'
import { kitKeyName } from '@/components/messages'
import { Button, inputClass, labelClass } from '@/components/ui/controls'

/** The virtual MD-7 is an object with a settable channel, like the device's MIDI page. */
function setDeviceChannel(md7: VirtualMd7, channel: number) {
  md7.channel = channel
}

export function VirtualMd7Panel({ md7 }: { md7: VirtualMd7 }) {
  const { t } = useTranslation()
  const [open, setOpen] = useState(true)
  const [velocity, setVelocity] = useState(100)
  const [channel, setChannel] = useState(md7.channel)
  const [plugged, setPlugged] = useState(md7.input.state === 'connected')
  const [down, setDown] = useState<ReadonlySet<number>>(new Set())
  const held = useRef(new Set<number>())
  const bodyId = useId()

  const press = (key: number) => {
    if (held.current.has(key)) return
    held.current.add(key)
    setDown(new Set(held.current))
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
    <aside
      aria-label={t('emulator.panel')}
      className="sticky bottom-0 z-10 border-t border-accent bg-surface"
    >
      <div className="mx-auto flex max-w-6xl items-center justify-between gap-2 px-4 py-2">
        <h2 className="text-sm">{t('emulator.panel')}</h2>
        <Button
          variant="quiet"
          aria-expanded={open}
          aria-controls={bodyId}
          onClick={() => setOpen(!open)}
          icon={open ? <ChevronDown size={16} aria-hidden /> : <ChevronUp size={16} aria-hidden />}
        >
          {open ? t('emulator.hide') : t('emulator.show')}
        </Button>
      </div>
      <div id={bodyId} hidden={!open} className="mx-auto max-w-6xl px-4 pb-3">
        <div className="flex flex-wrap items-end gap-4">
          <KeyBed
            navigable
            label={t('emulator.keys')}
            className="w-full max-w-md"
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
                  'h-10 w-full touch-none border text-xs select-none',
                  down.has(key) ? 'border-accent bg-accent text-heading' : 'border-border',
                  !down.has(key) && (black ? 'bg-background' : 'bg-surface-foreground/10'),
                )}
              >
                {kitKeyName(key)}
              </button>
            )}
          />
          <label className={labelClass}>
            {t('emulator.velocity', { value: velocity })}
            <input
              type="range"
              min={1}
              max={127}
              value={velocity}
              onChange={(event) => setVelocity(Number(event.target.value))}
              className="accent-accent"
            />
          </label>
          <label className={labelClass}>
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
