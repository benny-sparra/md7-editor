/**
 * Keys that play a patch for as long as they're held: by pointer, with Space or Enter, or with the
 * computer keyboard (`@/lib/computer-keys`), in an octave moved with two buttons or Z and X. Laid
 * out on the Synth screen by `./synth-keys`.
 */
import { Minus, Plus } from 'lucide-react'
import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'

import { ownsKeys, useKeyboardLayout } from '@/hooks/use-computer-keys'
import { PATCH_OUTPUTS, type PatchOutput } from '@/hooks/use-patch-output'
import { SHORT_NOTE_MS, usePatchKeys, type PatchKeys } from '@/hooks/use-patch-keys'
import type { MonitorActions, MonitorState } from '@/hooks/use-monitor'
import { useRipples } from '@/hooks/use-ripples'
import { KIT_FIRST_NOTE, KIT_KEYS } from '@/lib/card/types'
import {
  codeLabel,
  computerKeyLabel,
  kitKeyForCode,
  OCTAVE_DOWN_CODE,
  OCTAVE_UP_CODE,
} from '@/lib/computer-keys'
import { cn } from '@/lib/utils'
import { KeyRipple } from '@/components/device/key-ripple'
import { keyCapClass, octaveMarkClass } from '@/components/device/md7-device'
import { errorMessage, noteName } from '@/components/messages'
import { IconButton } from '@/components/ui/icon-button'
import { InfoTip } from '@/components/ui/info-tip'
import { Segmented } from '@/components/ui/segmented'
import { Toast, useDismissable } from '@/components/ui/toast'

/** The MD-7 shifts its keys up to two octaves either way (ref 05 §2.3). */
const OCTAVES = 2

/** What the keys play. */
export interface KeySound {
  /** Why it would make no sound, if it wouldn't. */
  silent: string | null
  /** Says where the notes go: held ones end when it changes. */
  destination: string
  /** What plays them, as `usePatchKeys` takes it. */
  to: () => Parameters<PatchKeys['press']>[1]
  /** Called as a key starts a note. */
  onPlay?: () => void
}

/** The octave the keys are in, kept by the caller so the editor's keys start in the list's. */
export interface KeyOctave {
  octave: number
  setOctave: (change: (current: number) => number) => void
}

/**
 * The notes, the octave and the computer keys behind a set of keys. The computer keys play from
 * anywhere on the page but a text field, a menu or a dialog, as on the Pads screen. A key is also
 * lit while the MD-7 plays its note.
 */
export function usePlayableKeys(
  sound: KeySound,
  { octave, setOctave }: KeyOctave,
  monitor: { state: MonitorState; actions: MonitorActions },
) {
  const { t } = useTranslation()
  const keys = usePatchKeys()
  const { ripples, strike } = useRipples()
  const [focused, setFocused] = useState(0)
  /** The computer keys that are down, and the note each one started. */
  const typed = useRef(new Map<string, number>())
  const layout = useKeyboardLayout()
  const first = KIT_FIRST_NOTE + 12 * octave
  const off = sound.silent !== null

  const press = (note: number) => {
    if (off) return
    if (!keys.held.includes(note)) strike(note - first, octave)
    sound.onPlay?.()
    void keys.press(note, sound.to())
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
    [sound.destination, releaseAll],
  )

  // A ring from each message, so a tap that comes and goes between renders still shows. The MD-7
  // sends back the notes it's sent: the key pressed here has had its ring.
  const onScreen = useRef({ first, octave, held: keys.held })
  useEffect(() => {
    onScreen.current = { first, octave, held: keys.held }
  }, [first, octave, keys.held])
  const { subscribe } = monitor.actions
  useEffect(
    () =>
      subscribe((event) => {
        const now = onScreen.current
        if (event.type !== 'note-on' || now.held.includes(event.note)) return
        const key = event.note - now.first
        if (key >= 0 && key < KIT_KEYS) strike(key, now.octave)
      }),
    [subscribe, strike],
  )
  const { heldNotes, outsideNotes } = monitor.state.monitor

  const shiftOctave = (by: -1 | 1) => {
    releaseTyped()
    setOctave((current) => Math.min(OCTAVES, Math.max(-OCTAVES, current + by)))
  }

  useEffect(() => {
    const down = (event: KeyboardEvent) => {
      if (event.defaultPrevented) return
      // Modified presses are the browser's. macOS also drops the key-up of a letter let go
      // while Command is held, so held notes end here rather than sound on.
      if (event.ctrlKey || event.metaKey || event.altKey) return releaseTyped()
      if (ownsKeys(event.target)) return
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
    const up = (event: KeyboardEvent) => {
      const note = typed.current.get(event.code)
      if (note === undefined) return
      typed.current.delete(event.code)
      keys.release(note)
    }
    // `usePatchKeys` ends the notes themselves when the browser window loses focus.
    const forget = () => typed.current.clear()
    window.addEventListener('keydown', down)
    window.addEventListener('keyup', up)
    window.addEventListener('blur', forget)
    return () => {
      window.removeEventListener('keydown', down)
      window.removeEventListener('keyup', up)
      window.removeEventListener('blur', forget)
    }
  })

  return {
    ...keys,
    /** The notes whose keys are lit: held here or on the MD-7. */
    lit: [...keys.held, ...heldNotes, ...outsideNotes],
    ripples,
    off,
    octave,
    shiftOctave,
    first,
    /** The notes the keys cover, such as C4–C5. */
    range: t('patches.keyboard.range', {
      from: noteName(first),
      to: noteName(first + KIT_KEYS - 1),
    }),
    layout,
    press,
    focused,
    setFocused,
  }
}

type PlayableKeys = ReturnType<typeof usePlayableKeys>

/** One key, `index` from the left. Its looks beyond the cap are the caller's. */
export function PatchKey({
  keys,
  index,
  black,
  describedBy,
  className,
  children,
}: {
  keys: PlayableKeys
  index: number
  black: boolean
  /** What says why the keys are off, while they are. */
  describedBy: string
  className: string
  children: (key: { note: number; held: boolean; letter: string }) => ReactNode
}) {
  const { t } = useTranslation()
  const note = keys.first + index
  const held = keys.lit.includes(note)
  const letter = computerKeyLabel(index, keys.layout)
  return (
    <div className="relative flex w-full min-w-0">
      <KeyRipple ripple={keys.ripples[index]} />
      <button
        type="button"
        data-key={index}
        data-held={held || undefined}
        tabIndex={keys.focused === index ? 0 : -1}
        aria-label={t('patches.keyboard.key', { note: noteName(note) })}
        aria-keyshortcuts={letter}
        aria-disabled={keys.off || undefined}
        aria-describedby={keys.off ? describedBy : undefined}
        onFocus={() => keys.setFocused(index)}
        onPointerDown={(event) => {
          if (event.button !== 0) return
          // So the release arrives here even if the pointer has slid off the key.
          event.currentTarget.setPointerCapture?.(event.pointerId)
          keys.press(note)
        }}
        onPointerUp={() => keys.release(note)}
        onPointerCancel={() => keys.release(note)}
        onLostPointerCapture={() => keys.release(note)}
        onKeyDown={(event) => {
          if (event.key !== ' ' && event.key !== 'Enter') return
          // No click: the key going up ends the note.
          event.preventDefault()
          if (!event.repeat) keys.press(note)
        }}
        onKeyUp={(event) => {
          if (event.key !== ' ' && event.key !== 'Enter') return
          event.preventDefault()
          keys.release(note)
        }}
        onBlur={() => keys.release(note)}
        onClick={(event) => {
          // A click with no pointer or key behind it, as a screen reader sends: a short note.
          if (event.detail !== 0 || keys.off) return
          keys.press(note)
          setTimeout(() => keys.release(note), SHORT_NOTE_MS)
        }}
        // A long press on a touch screen would otherwise open a menu mid-note.
        onContextMenu={(event) => event.preventDefault()}
        className={cn(
          'flex w-full min-w-0 font-mono text-[11px] outline-offset-2 select-none aria-disabled:cursor-not-allowed',
          keyCapClass(black, held, false, keys.octave),
          className,
        )}
      >
        {children({ note, held, letter })}
      </button>
    </div>
  )
}

/**
 * Moves the keys an octave down or up, and shows the letter that does the same. At its limit it
 * keeps focus, and says why it does nothing.
 */
function OctaveButton({ keys, by }: { keys: PlayableKeys; by: -1 | 1 }) {
  const { t } = useTranslation()
  const limitId = useId()
  const limited = keys.octave === by * OCTAVES
  const letter = codeLabel(by < 0 ? OCTAVE_DOWN_CODE : OCTAVE_UP_CODE, keys.layout)
  const Icon = by < 0 ? Minus : Plus
  return (
    <>
      <IconButton
        variant="secondary"
        label={t(by < 0 ? 'patches.keyboard.octaveDown' : 'patches.keyboard.octaveUp')}
        icon={
          <span className="flex flex-col items-center gap-1">
            <Icon size={18} aria-hidden />
            <kbd
              aria-hidden
              className="rounded-xs border border-field-edge px-1.5 font-mono text-[11px] leading-4"
            >
              {letter}
            </kbd>
          </span>
        }
        aria-disabled={limited}
        aria-keyshortcuts={letter}
        aria-describedby={limited ? limitId : undefined}
        onClick={limited ? undefined : () => keys.shiftOctave(by)}
        className="min-w-0 flex-1 justify-center aria-disabled:cursor-not-allowed aria-disabled:opacity-60"
      />
      {limited && (
        <span id={limitId} hidden>
          {t(by < 0 ? 'patches.keyboard.lowest' : 'patches.keyboard.highest')}
        </span>
      )}
    </>
  )
}

/**
 * Which octave the keys are in, as a place among the five the MD-7 has, in the colour it lights
 * them, over the buttons that move it. Screen readers hear the keys' new range instead.
 */
export function OctaveControl({ keys }: { keys: PlayableKeys }) {
  const { t, i18n } = useTranslation()
  const signed = new Intl.NumberFormat(i18n.language, { signDisplay: 'exceptZero' })
  return (
    <div
      role="group"
      aria-label={t('patches.keyboard.octave')}
      className="flex w-full min-w-0 flex-col gap-1.5"
    >
      <div aria-hidden className="flex flex-col gap-1.5 px-0.5">
        <p className="flex justify-between gap-1 text-xs leading-4 text-muted-foreground">
          <span className="truncate">{t('patches.keyboard.octave')}</span>
          <span className="font-mono text-heading">{signed.format(keys.octave)}</span>
        </p>
        <div className="flex justify-between px-1">
          {Array.from({ length: 2 * OCTAVES + 1 }, (_, index) => index - OCTAVES).map((octave) => (
            <span
              key={octave}
              data-octave={octave}
              data-current={octave === keys.octave || undefined}
              className={cn(
                'size-2 rounded-full',
                octave === keys.octave ? octaveMarkClass(octave) : 'border border-field-edge',
              )}
            />
          ))}
        </div>
      </div>
      <div className="flex min-h-0 flex-1 gap-1.5">
        <OctaveButton keys={keys} by={-1} />
        <OctaveButton keys={keys} by={1} />
      </div>
    </div>
  )
}

/** What says where patches play, and which version of them. */
export function previewNoteKey(output: PatchOutput, onMd7: boolean) {
  if (!onMd7) return 'patches.previewNote'
  return output.live ? 'patches.previewNoteLive' : 'patches.previewNoteMd7'
}

/** Chooses between the browser and a connected MD-7; nothing with no MD-7 to choose. */
export function OutputSwitch({ output }: { output: PatchOutput }) {
  const { t } = useTranslation()
  if (!output.connected) return null
  return (
    <div className="flex items-center gap-1">
      <Segmented
        label={t('patches.keyboard.output')}
        value={output.output}
        options={PATCH_OUTPUTS.map((value) => ({
          value,
          label: t(`patches.keyboard.outputs.${value}`),
        }))}
        onChange={output.setOutput}
      />
      <InfoTip hover label={t('patches.keyboard.outputInfo')}>
        {t(previewNoteKey(output, output.toMd7))}
      </InfoTip>
    </div>
  )
}

/** Says that the synth is loading, or why it couldn't play. */
export function KeysStatus({ keys }: { keys: PlayableKeys }) {
  const { t } = useTranslation()
  const [error, dismissError] = useDismissable(keys.error)
  return (
    <>
      {keys.loading && <Toast>{t('patches.synthLoading')}</Toast>}
      {error && (
        <Toast tone="error" onDismiss={dismissError}>
          {errorMessage(t, error)}
        </Toast>
      )}
    </>
  )
}
