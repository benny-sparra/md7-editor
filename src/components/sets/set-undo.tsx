/**
 * Undo and redo for the active Set, on the Pads and Samples screens and in the slot editor. Each
 * says what it did in a toast. The slot editor's pair takes back only that slot's trim and tuning,
 * so nothing it shows, such as an audio edit not saved yet, is swapped from under it.
 */
import { Redo2, Undo2 } from 'lucide-react'
import type { TFunction } from 'i18next'
import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'

import { ownsKeys } from '@/hooks/use-computer-keys'
import type { SetController } from '@/hooks/use-set'
import { baseName } from '@/lib/card/card-store'
import type { SetChange } from '@/lib/sets/set-history'
import { cn } from '@/lib/utils'
import { kitKeyName } from '@/components/messages'
import { IconButton } from '@/components/ui/icon-button'
import { Toast } from '@/components/ui/toast'

const DIRECTIONS = ['undo', 'redo'] as const
type Direction = (typeof DIRECTIONS)[number]

/** The change in words, to go after "Undone:". */
function changeText(t: TFunction, change: SetChange): string {
  const nameOf = (file: string) => baseName(file).replace(/\.wav$/i, '')
  switch (change.kind) {
    case 'pad': {
      const { slot, file } = change
      const note = kitKeyName(change.key)
      return file === null
        ? t('setUndo.padMissing', { slot, note })
        : t('setUndo.pad', { name: nameOf(file), note })
    }
    case 'pad-cleared':
      return t('setUndo.padCleared', { note: kitKeyName(change.key) })
    case 'pads':
      return t('setUndo.pads', { count: change.count })
    case 'slot':
      return t('setUndo.slot', { name: nameOf(change.file), slot: change.slot })
    case 'slot-cleared':
      return t('setUndo.slotCleared', { name: nameOf(change.file), slot: change.slot })
    case 'trim':
    case 'tune':
      return t(`setUndo.${change.kind}`, { slot: change.slot })
    case 'slots':
      return t('setUndo.slots', { count: change.count })
    case 'slot-samples':
      return t('setUndo.slotSamples', { count: change.count })
    case 'pad-samples':
      return t('setUndo.padSamples', { count: change.count })
    case 'mixed':
      return t('setUndo.mixed')
  }
}

export interface SetUndo {
  /** What each would do, or null when there's nothing to do. */
  next: Record<Direction, SetChange | null>
  run: (direction: Direction) => void
  /** Whether it is held to one slot's trim and tuning. */
  slotOnly: boolean
  /** What the last one did, for the screen's notices. */
  notice: ReactNode
}

export function useSetUndo(
  set: SetController,
  {
    editing,
    onDone,
  }: {
    /** The slot the editor is open on, null for one open on something else. */
    editing?: number | null | undefined
    onDone?: (change: SetChange) => void
  },
): SetUndo {
  const { t } = useTranslation()
  const [done, setDone] = useState<{ text: string; count: number } | null>(null)
  const slotOnly = editing !== undefined
  const allowed = (change: SetChange | null) =>
    change &&
    (!slotOnly || ((change.kind === 'trim' || change.kind === 'tune') && change.slot === editing))
      ? change
      : null
  const next = { undo: allowed(set.state.undo), redo: allowed(set.state.redo) }

  const run = (direction: Direction) => {
    if (!next[direction]) return
    const change = set.actions[direction]()
    if (!change) return
    const edit = changeText(t, change)
    setDone((last) => ({
      text:
        direction === 'undo' ? t('sampleEdit.undone', { edit }) : t('sampleEdit.redone', { edit }),
      count: (last?.count ?? 0) + 1,
    }))
    onDone?.(change)
  }

  // A new toast each time, so the same words are read out again.
  const notice = done && (
    <Toast key={`undo-${done.count}`} onDismiss={() => setDone(null)} autoDismiss>
      {done.text}
    </Toast>
  )
  return { next, run, slotOnly, notice }
}

/** The letter pressed, or the one on that key of a Latin layout where the layout has none. */
const letterOf = ({ key, code }: KeyboardEvent) =>
  /^[a-z]$/i.test(key) ? key.toLowerCase() : code.replace(/^Key/, '').toLowerCase()

/**
 * Ctrl or Command + Z, with Shift to redo, and Ctrl + Y, anywhere but in a text field, a menu or
 * another dialog, which have their own.
 */
export function useUndoKeys({ run }: SetUndo, active: boolean) {
  const latest = useRef(run)
  latest.current = run
  useEffect(() => {
    if (!active) return
    const onKey = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.altKey || ownsKeys(event.target)) return
      // Focus can be on the page behind a dialog.
      if (document.querySelector('dialog[open]:not([data-plays-keys])')) return
      const letter = letterOf(event)
      const redoes = letter === 'y' && event.ctrlKey && !event.metaKey && !event.shiftKey
      if (!redoes && !(letter === 'z' && (event.ctrlKey || event.metaKey))) return
      event.preventDefault()
      latest.current(redoes || event.shiftKey ? 'redo' : 'undo')
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [active])
}

/**
 * The pair of buttons. They stay in place, and keep focus, with nothing to do. `quiet` suits a
 * toolbar of bare icons.
 */
export function UndoButtons({ undo, quiet = false }: { undo: SetUndo; quiet?: boolean }) {
  const { t } = useTranslation()
  const id = useId()
  const why = {
    undo: undo.slotOnly ? t('setUndo.noTrimUndo') : t('sampleEdit.nothingToUndo'),
    redo: undo.slotOnly ? t('setUndo.noTrimRedo') : t('sampleEdit.nothingToRedo'),
  }
  return (
    <span className={cn('flex gap-1', quiet && 'ml-3')}>
      {DIRECTIONS.map((direction) => {
        const change = undo.next[direction]
        const Icon = direction === 'undo' ? Undo2 : Redo2
        return (
          <span key={direction} className="contents">
            <IconButton
              variant={quiet ? 'quiet' : 'secondary'}
              size="icon"
              className={cn(!quiet && 'size-9', !change && 'cursor-not-allowed opacity-50')}
              label={t(`sampleEdit.${direction}`)}
              icon={<Icon size={16} aria-hidden />}
              aria-disabled={change ? undefined : true}
              aria-describedby={`${id}-${direction}`}
              aria-keyshortcuts={
                direction === 'undo' ? 'Control+Z Meta+Z' : 'Control+Shift+Z Meta+Shift+Z Control+Y'
              }
              onClick={() => undo.run(direction)}
            />
            <span id={`${id}-${direction}`} hidden>
              {change ? changeText(t, change) : why[direction]}
            </span>
          </span>
        )
      })}
    </span>
  )
}
