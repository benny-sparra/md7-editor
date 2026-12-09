/**
 * Presses the MD-7's own controls from the screen mirror: the mode, AUX1–3, Fn and the 13 keys. Each
 * press is a console command (`@/lib/screen/controls`); the mirrored screen shows the result.
 * Keys and Fn are held while the pointer or key is down, as on the device.
 */
import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react'
import { useTranslation } from 'react-i18next'

import {
  SWITCHABLE_MODES,
  auxCommand,
  fnCommand,
  keyCommand,
  MODE_COMMANDS,
  type AuxButton,
} from '@/lib/screen/controls'
import type { ScreenPage } from '@/lib/screen/page'
import { cn } from '@/lib/utils'
import { keyCapClass } from '@/components/device/md7-device'
import { KeyBed } from '@/components/kit/key-bed'
import { kitKeyName } from '@/components/messages'
import { Button } from '@/components/ui/controls'
import { useRoving } from '@/components/ui/use-roving'

const AUX_BUTTONS: AuxButton[] = [1, 2, 3]

/** Space and Enter hold a key or Fn from the keyboard; a held key's repeats are ignored. */
const isPressKey = (event: KeyboardEvent) => event.key === ' ' || event.key === 'Enter'

export function ScreenControls({
  page,
  press,
}: {
  page: ScreenPage
  press: (command: string) => void
}) {
  const { t } = useTranslation()
  const headingId = useId()
  const unavailableId = useId()
  const fnHintId = useId()
  const modes = useRoving(SWITCHABLE_MODES.length)
  const buttons = useRoving(AUX_BUTTONS.length + 1)

  const [down, setDown] = useState<ReadonlySet<number>>(new Set())
  const [fnDown, setFnDown] = useState(false)
  const held = useRef(new Set<number>())
  const fnHeld = useRef(false)
  const pressRef = useRef(press)
  useEffect(() => {
    pressRef.current = press
  }, [press])

  // Let go of anything still held when the controls go, so no key or Fn stays down on the device.
  useEffect(() => {
    const keys = held.current
    const fn = fnHeld
    return () => {
      for (const key of keys) pressRef.current(keyCommand(key, false))
      if (fn.current) pressRef.current(fnCommand(false))
    }
  }, [])

  const holdKey = (key: number) => {
    if (held.current.has(key)) return
    held.current.add(key)
    setDown(new Set(held.current))
    press(keyCommand(key, true))
  }
  const releaseKey = (key: number) => {
    if (!held.current.delete(key)) return
    setDown(new Set(held.current))
    press(keyCommand(key, false))
  }
  const setFn = (isDown: boolean) => {
    if (fnHeld.current === isDown) return
    fnHeld.current = isDown
    setFnDown(isDown)
    press(fnCommand(isDown))
  }

  return (
    <section
      aria-labelledby={headingId}
      className="flex flex-col gap-3 border-t border-border pt-3"
    >
      <h3 id={headingId} className="text-base text-heading">
        {t('screen.controls.heading')}
      </h3>

      <div
        role="toolbar"
        tabIndex={-1}
        aria-label={t('screen.controls.mode')}
        onKeyDown={modes.onKeyDown}
        className="flex flex-wrap gap-1.5"
      >
        {SWITCHABLE_MODES.map((mode, index) => (
          <Button
            key={mode}
            {...modes.itemProps(index)}
            aria-pressed={page === mode}
            onClick={() => press(MODE_COMMANDS[mode])}
          >
            {t(`screen.page.${mode}.title`)}
          </Button>
        ))}
      </div>

      <div
        role="toolbar"
        tabIndex={-1}
        aria-label={t('screen.controls.buttons')}
        onKeyDown={buttons.onKeyDown}
        className="flex flex-wrap gap-1.5"
      >
        {AUX_BUTTONS.map((aux, index) => {
          const command = auxCommand(page, aux)
          return (
            <Button
              key={aux}
              {...buttons.itemProps(index)}
              aria-disabled={command ? undefined : true}
              aria-describedby={command ? undefined : unavailableId}
              title={command ? undefined : t('screen.controls.unavailable')}
              className="aria-disabled:cursor-not-allowed aria-disabled:opacity-60"
              onClick={() => {
                if (command) press(command)
              }}
            >
              {t(`screen.control.aux${aux}`)}
            </Button>
          )
        })}
        <Button
          {...buttons.itemProps(AUX_BUTTONS.length)}
          aria-pressed={fnDown}
          aria-describedby={fnHintId}
          className="touch-none select-none"
          onPointerDown={(event) => {
            event.currentTarget.setPointerCapture?.(event.pointerId)
            setFn(true)
          }}
          onPointerUp={() => setFn(false)}
          onPointerCancel={() => setFn(false)}
          onKeyDown={(event) => {
            if (!isPressKey(event)) return
            event.preventDefault()
            if (!event.repeat) setFn(true)
          }}
          onKeyUp={(event) => {
            if (isPressKey(event)) setFn(false)
          }}
          onBlur={() => setFn(false)}
        >
          {t('screen.control.fn')}
        </Button>
        <p id={unavailableId} className="sr-only">
          {t('screen.controls.unavailable')}
        </p>
        <p id={fnHintId} className="sr-only">
          {t('screen.fnDefault')}
        </p>
      </div>

      <KeyBed
        navigable
        label={t('screen.controls.keys')}
        className="max-w-md"
        renderKey={(key, black) => (
          <button
            type="button"
            data-key={key}
            aria-label={t('screen.controls.key', { note: kitKeyName(key) })}
            aria-pressed={down.has(key)}
            onPointerDown={(event) => {
              event.currentTarget.setPointerCapture?.(event.pointerId)
              holdKey(key)
            }}
            onPointerUp={() => releaseKey(key)}
            onPointerCancel={() => releaseKey(key)}
            onKeyDown={(event) => {
              if (!isPressKey(event)) return
              event.preventDefault()
              if (!event.repeat) holdKey(key)
            }}
            onKeyUp={(event) => {
              if (isPressKey(event)) releaseKey(key)
            }}
            onBlur={() => releaseKey(key)}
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

      <p className="text-xs text-muted-foreground">{t('screen.controls.discs')}</p>
    </section>
  )
}
