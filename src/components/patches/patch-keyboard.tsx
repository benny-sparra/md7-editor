/**
 * The floating keyboard, opened from the header on any screen: the MD-7's 13 keys, playing the
 * patch last chosen on the Patches screen (the first factory patch until then) for as long as a
 * key is held, by pointer, with Space or Enter, or with the computer keyboard
 * (`@/lib/computer-keys`) while focus is in the window. The keys are one tab stop moved with the
 * arrow keys, Home and End; two buttons, or Z and X, move them down or up an octave, and a held
 * key lights in that octave's colour, as on the device. While an MD-7 is connected, a switch
 * sends the notes to it instead of the browser's synth.
 */
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { useEffect, useId, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react'
import { useTranslation } from 'react-i18next'

import { useKeyboardLayout } from '@/hooks/use-computer-keys'
import { useMd7Notes } from '@/hooks/use-md7-notes'
import type { MonitorActions, MonitorState } from '@/hooks/use-monitor'
import { SHORT_NOTE_MS, usePatchKeys } from '@/hooks/use-patch-keys'
import { KIT_FIRST_NOTE, KIT_KEYS } from '@/lib/card/types'
import {
  codeLabel,
  computerKeyLabel,
  kitKeyForCode,
  OCTAVE_DOWN_CODE,
  OCTAVE_UP_CODE,
} from '@/lib/computer-keys'
import { FACTORY_PATCHES } from '@/lib/patches/factory'
import { factoryPatchWire } from '@/lib/patches/wire'
import { cn } from '@/lib/utils'
import { keyCapClass } from '@/components/device/md7-device'
import { KeyBed } from '@/components/kit/key-bed'
import { errorMessage, noteName } from '@/components/messages'
import { FloatingWindow } from '@/components/shell/floating-window'
import { IconButton } from '@/components/ui/icon-button'
import { Toast, useDismissable } from '@/components/ui/toast'

/** The MD-7 shifts its keys up to two octaves either way (ref 05 §2.3). */
const OCTAVES = 2

/** What the keys play. */
export interface KeyboardPatch {
  name: string
  /** The factory patch the MD-7 has for it, or null for one of the user's own. */
  md7: number | null
  /** Its AMY string as it is now. */
  wire: () => string
  /** Why it would make no sound, if it wouldn't. */
  silent: string | null
  /** Called as a key starts a note. */
  onPlay?: () => void
}

const DEFAULT_PATCH: KeyboardPatch = {
  name: FACTORY_PATCHES[0].name,
  md7: FACTORY_PATCHES[0].index,
  wire: () => factoryPatchWire(FACTORY_PATCHES[0]),
  silent: null,
}

const OUTPUTS = ['browser', 'md7'] as const
type Output = (typeof OUTPUTS)[number]

/** Where the notes play: radio buttons, so one tab stop moved with the arrow keys. */
function OutputSwitch({
  value,
  noteId,
  onChange,
}: {
  value: Output
  /** What to know about playing on the MD-7. */
  noteId: string
  onChange: (output: Output) => void
}) {
  const { t } = useTranslation()
  const name = useId()

  const jump = (event: ReactKeyboardEvent<HTMLInputElement>) => {
    const to = { Home: 0, End: OUTPUTS.length - 1 }[event.key]
    if (to === undefined) return
    event.preventDefault()
    const radios = event.currentTarget.closest('[role="radiogroup"]')?.querySelectorAll('input')
    radios?.[to].focus()
    onChange(OUTPUTS[to])
  }

  return (
    <div
      role="radiogroup"
      aria-label={t('patches.keyboard.output')}
      className="flex rounded-sm border border-field-edge bg-well p-0.5"
    >
      {OUTPUTS.map((output) => (
        <label
          key={output}
          className={cn(
            'relative flex h-7 cursor-pointer items-center rounded-xs px-2.5 font-display text-[10px] font-semibold tracking-[0.12em] uppercase has-focus-visible:outline-2 has-focus-visible:outline-glow',
            output === value
              ? 'bg-key text-key-ink shadow-[inset_0_-2px_0_var(--color-key-edge)]'
              : 'text-muted-foreground hover:text-heading',
          )}
        >
          <input
            type="radio"
            name={name}
            checked={output === value}
            onChange={() => onChange(output)}
            onKeyDown={jump}
            aria-describedby={output === 'md7' ? noteId : undefined}
            className="absolute inset-0 cursor-pointer opacity-0"
          />
          {t(`patches.keyboard.outputs.${output}`)}
        </label>
      ))}
    </div>
  )
}

/** One end of the octave control. At its limit it keeps focus, and says why it does nothing. */
function OctaveButton({
  label,
  shortcut,
  limit,
  icon,
  onClick,
}: {
  label: string
  /** The letter on the computer key that does the same. */
  shortcut: string
  /** Why it can't go further, while it can't. */
  limit: string | null
  icon: typeof ChevronLeft
  onClick: () => void
}) {
  const limitId = useId()
  const Icon = icon
  return (
    <>
      <IconButton
        variant="secondary"
        size="icon"
        label={label}
        icon={<Icon size={16} aria-hidden />}
        aria-disabled={limit !== null}
        aria-keyshortcuts={shortcut}
        aria-describedby={limit ? limitId : undefined}
        onClick={limit ? undefined : onClick}
        className="aria-disabled:cursor-not-allowed aria-disabled:opacity-60"
      />
      {limit && (
        <span id={limitId} hidden>
          {limit}
        </span>
      )}
    </>
  )
}

export function PatchKeyboard({
  patch: chosen,
  monitor,
  subscribeMidi,
  onClose,
}: {
  /** The patch chosen on the Patches screen, or null until one is. */
  patch: KeyboardPatch | null
  monitor: MonitorState
  subscribeMidi: MonitorActions['subscribe']
  onClose: () => void
}) {
  const { t } = useTranslation()
  const keys = usePatchKeys()
  const [error, dismissError] = useDismissable(keys.error)
  const [octave, setOctave] = useState(0)
  const [focused, setFocused] = useState(0)
  const noteId = useId()
  const root = useRef<HTMLDivElement>(null)
  /** The computer keys that are down, and the note each one started. */
  const typed = useRef(new Map<string, number>())
  const layout = useKeyboardLayout()
  const patch = chosen ?? DEFAULT_PATCH
  const first = KIT_FIRST_NOTE + 12 * octave
  const [output, setOutput] = useState<Output>('browser')
  const outputNoteId = useId()
  const connected = monitor.connection === 'connected'
  const toMd7 = connected && output === 'md7'
  const openMd7 = useMd7Notes({
    patch: toMd7 && patch.silent === null ? patch.md7 : null,
    // The MD-7 sends on the channel it listens on, so what it last played says which.
    channel: monitor.monitor.channel ?? 1,
    subscribe: subscribeMidi,
  })
  /** Why the keys would make no sound, if they wouldn't. */
  const why =
    patch.silent ??
    (toMd7 && patch.md7 === null ? t('patches.keyboard.notOnMd7', { name: patch.name }) : null)
  const off = why !== null

  // The window sits at the end of the page, so opening it takes focus to the keys.
  useEffect(() => {
    root.current?.querySelector<HTMLElement>('[data-key="0"]')?.focus({ preventScroll: true })
  }, [])

  const press = (note: number) => {
    if (off) return
    patch.onPlay?.()
    void keys.press(note, toMd7 ? openMd7 : patch.wire())
  }

  const releaseTyped = () => {
    typed.current.forEach(keys.release)
    typed.current.clear()
  }

  // Held notes end where they started when the notes are about to go somewhere else.
  const { releaseAll } = keys
  useEffect(
    () => () => {
      typed.current.clear()
      releaseAll()
    },
    [toMd7, releaseAll],
  )

  const shiftOctave = (by: -1 | 1) => {
    releaseTyped()
    setOctave((current) => Math.min(OCTAVES, Math.max(-OCTAVES, current + by)))
  }

  // Single letters play only while focus is in the window (WCAG 2.1.4). Preventing the default
  // also stops the Kit screen, which listens for the same keys, from playing its own.
  useEffect(() => {
    const element = root.current
    const down = (event: KeyboardEvent) => {
      // Modified presses are the browser's. macOS also drops the key-up of a letter let go
      // while Command is held, so held notes end here rather than sound on.
      if (event.ctrlKey || event.metaKey || event.altKey) return releaseTyped()
      const key = kitKeyForCode(event.code)
      const shift = event.code === OCTAVE_DOWN_CODE ? -1 : event.code === OCTAVE_UP_CODE ? 1 : null
      if (key === null && shift === null) return
      event.preventDefault()
      if (event.repeat) return
      if (shift !== null) return shiftOctave(shift)
      if (key === null || off || typed.current.has(event.code)) return
      typed.current.set(event.code, first + key)
      press(first + key)
    }
    // On the window, as focus may have left before the key comes up.
    const up = (event: KeyboardEvent) => {
      const note = typed.current.get(event.code)
      if (note === undefined) return
      typed.current.delete(event.code)
      keys.release(note)
    }
    // `usePatchKeys` ends the notes themselves when the browser window loses focus.
    const forget = () => typed.current.clear()
    element?.addEventListener('keydown', down)
    window.addEventListener('keyup', up)
    window.addEventListener('blur', forget)
    return () => {
      element?.removeEventListener('keydown', down)
      window.removeEventListener('keyup', up)
      window.removeEventListener('blur', forget)
    }
  })

  return (
    // No box of its own: it only hears the keys pressed anywhere in the window.
    <div ref={root} className="contents">
      <FloatingWindow
        title={t('patches.keyboard.title')}
        closeLabel={t('patches.keyboard.close')}
        onClose={onClose}
        closeOnEscape
        padPage
        width="w-[min(36rem,calc(100vw-1rem))]"
        placement="bottom-20 left-2 sm:left-6"
      >
        <div data-patch-keyboard className="flex flex-col gap-3 p-3">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
            {connected && (
              <OutputSwitch value={output} noteId={outputNoteId} onChange={setOutput} />
            )}
            <div
              role="group"
              aria-label={t('patches.keyboard.octave')}
              className="ml-auto flex items-center gap-2"
            >
              <kbd aria-hidden className="font-mono text-xs text-foreground">
                {codeLabel(OCTAVE_DOWN_CODE, layout)}
              </kbd>
              <OctaveButton
                label={t('patches.keyboard.octaveDown')}
                shortcut={codeLabel(OCTAVE_DOWN_CODE, layout)}
                limit={octave <= -OCTAVES ? t('patches.keyboard.lowest') : null}
                icon={ChevronLeft}
                onClick={() => shiftOctave(-1)}
              />
              <span role="status" className="min-w-18 text-center font-mono text-xs text-heading">
                {t('patches.keyboard.range', {
                  from: noteName(first),
                  to: noteName(first + KIT_KEYS - 1),
                })}
              </span>
              <OctaveButton
                label={t('patches.keyboard.octaveUp')}
                shortcut={codeLabel(OCTAVE_UP_CODE, layout)}
                limit={octave >= OCTAVES ? t('patches.keyboard.highest') : null}
                icon={ChevronRight}
                onClick={() => shiftOctave(1)}
              />
              <kbd aria-hidden className="font-mono text-xs text-foreground">
                {codeLabel(OCTAVE_UP_CODE, layout)}
              </kbd>
            </div>
          </div>
          {off && (
            <p id={noteId} className="text-sm text-foreground">
              {why}
            </p>
          )}
          {connected && (
            // Read as the MD-7 button's description even while it isn't shown.
            <p id={outputNoteId} hidden={!toMd7} className="text-sm text-muted-foreground">
              {t('patches.keyboard.md7Note')}
            </p>
          )}
          <KeyBed
            fit
            navigable
            label={t('patches.keyboard.keys')}
            className="w-full"
            renderKey={(key, black) => {
              const note = first + key
              const held = keys.held.includes(note)
              return (
                <button
                  type="button"
                  data-key={key}
                  data-held={held || undefined}
                  tabIndex={focused === key ? 0 : -1}
                  aria-label={t('patches.keyboard.key', { note: noteName(note) })}
                  aria-keyshortcuts={computerKeyLabel(key, layout)}
                  aria-disabled={off || undefined}
                  aria-describedby={off ? noteId : undefined}
                  onFocus={() => setFocused(key)}
                  onPointerDown={(event) => {
                    if (event.button !== 0) return
                    // So the release arrives here even if the pointer has slid off the key.
                    event.currentTarget.setPointerCapture?.(event.pointerId)
                    press(note)
                  }}
                  onPointerUp={() => keys.release(note)}
                  onPointerCancel={() => keys.release(note)}
                  onLostPointerCapture={() => keys.release(note)}
                  onKeyDown={(event) => {
                    if (event.key !== ' ' && event.key !== 'Enter') return
                    // No click: the key going up ends the note.
                    event.preventDefault()
                    if (!event.repeat) press(note)
                  }}
                  onKeyUp={(event) => {
                    if (event.key !== ' ' && event.key !== 'Enter') return
                    event.preventDefault()
                    keys.release(note)
                  }}
                  onBlur={() => keys.release(note)}
                  onClick={(event) => {
                    // A click with no pointer or key behind it, as a screen reader sends: a short note.
                    if (event.detail !== 0 || off) return
                    press(note)
                    setTimeout(() => keys.release(note), SHORT_NOTE_MS)
                  }}
                  // A long press on a touch screen would otherwise open a menu mid-note.
                  onContextMenu={(event) => event.preventDefault()}
                  className={cn(
                    'flex w-full min-w-0 touch-none flex-col items-center justify-end gap-0.5 pb-1.5 font-mono text-[11px] outline-offset-2 select-none aria-disabled:cursor-not-allowed',
                    black ? 'h-12' : 'h-16',
                    keyCapClass(black, held, false, octave),
                  )}
                >
                  <kbd aria-hidden className="font-mono">
                    {computerKeyLabel(key, layout)}
                  </kbd>
                  {/* A dot as well as the colour: a lit key in the middle octave is white. */}
                  {held ? (
                    <span aria-hidden className="size-2 rounded-full bg-current" />
                  ) : (
                    note % 12 === 0 && <span aria-hidden>{noteName(note)}</span>
                  )}
                </button>
              )
            }}
          />
          {keys.loading && <Toast>{t('patches.synthLoading')}</Toast>}
          {error && (
            <Toast tone="error" onDismiss={dismissError}>
              {errorMessage(t, error)}
            </Toast>
          )}
        </div>
      </FloatingWindow>
    </div>
  )
}
