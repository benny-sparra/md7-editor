/**
 * The floating keyboard, opened from the header on any screen: the MD-7's 13 keys, playing the
 * patch last chosen on the Patches screen (the first factory patch until then) for as long as a
 * key is held, by pointer or with Space or Enter. The keys are one tab stop moved with the arrow
 * keys, Home and End; two buttons move them down or up an octave, and a held key lights in that
 * octave's colour, as on the device.
 */
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { useEffect, useId, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { SHORT_NOTE_MS, usePatchKeys } from '@/hooks/use-patch-keys'
import { KIT_FIRST_NOTE, KIT_KEYS } from '@/lib/card/types'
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
  /** Its AMY string as it is now. */
  wire: () => string
  /** Why it would make no sound, if it wouldn't. */
  silent: string | null
  /** Called as a key starts a note. */
  onPlay?: () => void
}

const DEFAULT_PATCH: KeyboardPatch = {
  name: FACTORY_PATCHES[0].name,
  wire: () => factoryPatchWire(FACTORY_PATCHES[0]),
  silent: null,
}

/** One end of the octave control. At its limit it keeps focus, and says why it does nothing. */
function OctaveButton({
  label,
  limit,
  icon,
  onClick,
}: {
  label: string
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
  onClose,
}: {
  /** The patch chosen on the Patches screen, or null until one is. */
  patch: KeyboardPatch | null
  onClose: () => void
}) {
  const { t } = useTranslation()
  const keys = usePatchKeys()
  const [error, dismissError] = useDismissable(keys.error)
  const [octave, setOctave] = useState(0)
  const [focused, setFocused] = useState(0)
  const noteId = useId()
  const body = useRef<HTMLDivElement>(null)
  const patch = chosen ?? DEFAULT_PATCH
  const first = KIT_FIRST_NOTE + 12 * octave
  const off = patch.silent !== null

  // The window sits at the end of the page, so opening it takes focus to the keys.
  useEffect(() => {
    body.current?.querySelector<HTMLElement>('[data-key="0"]')?.focus({ preventScroll: true })
  }, [])

  const press = (note: number) => {
    if (off) return
    patch.onPlay?.()
    void keys.press(note, patch.wire())
  }

  return (
    <FloatingWindow
      title={t('patches.keyboard.title')}
      closeLabel={t('patches.keyboard.close')}
      onClose={onClose}
      closeOnEscape
      padPage
      width="w-[min(36rem,calc(100vw-1rem))]"
      placement="bottom-20 left-2 sm:left-6"
    >
      <div ref={body} data-patch-keyboard className="flex flex-col gap-3 p-3">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <p id={noteId} className="mr-auto min-w-0 flex-1 text-sm text-foreground">
            {patch.silent ?? t('patches.keyboard.plays', { name: patch.name })}
          </p>
          <div
            role="group"
            aria-label={t('patches.keyboard.octave')}
            className="flex items-center gap-2"
          >
            <OctaveButton
              label={t('patches.keyboard.octaveDown')}
              limit={octave <= -OCTAVES ? t('patches.keyboard.lowest') : null}
              icon={ChevronLeft}
              onClick={() => setOctave(octave - 1)}
            />
            <span role="status" className="min-w-18 text-center font-mono text-xs text-heading">
              {t('patches.keyboard.range', {
                from: noteName(first),
                to: noteName(first + KIT_KEYS - 1),
              })}
            </span>
            <OctaveButton
              label={t('patches.keyboard.octaveUp')}
              limit={octave >= OCTAVES ? t('patches.keyboard.highest') : null}
              icon={ChevronRight}
              onClick={() => setOctave(octave + 1)}
            />
          </div>
        </div>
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
                  'flex w-full min-w-0 touch-none items-end justify-center pb-1.5 font-mono text-[11px] outline-offset-2 select-none aria-disabled:cursor-not-allowed',
                  black ? 'h-12' : 'h-16',
                  keyCapClass(black, held, false, octave),
                )}
              >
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
  )
}
