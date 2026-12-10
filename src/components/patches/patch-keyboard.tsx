/**
 * The Patches screen's keyboard: the MD-7's 13 keys, playing the chosen patch for as long as a
 * key is held, by pointer or with Space or Enter. The keys are one tab stop moved with the arrow
 * keys, Home and End; two buttons move them down or up an octave, and a held key lights in that
 * octave's colour, as on the device.
 */
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { useId, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { SHORT_NOTE_MS, usePatchKeys } from '@/hooks/use-patch-keys'
import { KIT_FIRST_NOTE, KIT_KEYS } from '@/lib/card/types'
import { cn } from '@/lib/utils'
import { keyCapClass } from '@/components/device/md7-device'
import { KeyBed } from '@/components/kit/key-bed'
import { errorMessage, noteName } from '@/components/messages'
import { IconButton } from '@/components/ui/icon-button'
import { Toast, useDismissable } from '@/components/ui/toast'

/** The MD-7 shifts its keys up to two octaves either way (ref 05 §2.3). */
const OCTAVES = 2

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
  patch,
  onPlay,
}: {
  /**
   * What the keys play, or null until a patch is chosen. `wire` is its AMY string as it is now,
   * and `silent` says why it would make no sound, if it wouldn't.
   */
  patch: { name: string; wire: () => string; silent: string | null } | null
  /** Called as a key starts a note. */
  onPlay: () => void
}) {
  const { t } = useTranslation()
  const keys = usePatchKeys()
  const [error, dismissError] = useDismissable(keys.error)
  const [octave, setOctave] = useState(0)
  const [focused, setFocused] = useState(0)
  const headingId = useId()
  const noteId = useId()
  const first = KIT_FIRST_NOTE + 12 * octave
  const off = !patch || patch.silent !== null

  const press = (note: number) => {
    if (!patch || off) return
    onPlay()
    void keys.press(note, patch.wire())
  }

  return (
    <section
      aria-labelledby={headingId}
      data-patch-keyboard
      // Stays at the foot of the window, unless the window is too short to spare the room.
      className="bottom-0 z-10 mt-auto flex flex-col gap-2 border-t border-border-strong bg-background py-3 [@media(min-height:36rem)]:sticky"
    >
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <h3
          id={headingId}
          className="font-display text-[10px] tracking-[0.14em] text-muted-foreground uppercase"
        >
          {t('patches.keyboard.title')}
        </h3>
        <p
          id={noteId}
          className={cn('mr-auto min-w-0 text-sm text-foreground', !patch?.silent && 'truncate')}
        >
          {patch
            ? (patch.silent ?? t('patches.keyboard.plays', { name: patch.name }))
            : t('patches.keyboard.choose')}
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
        className="w-full max-w-xl"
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
    </section>
  )
}
