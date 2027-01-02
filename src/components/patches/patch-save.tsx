/**
 * Saving patches to the MD-7: a Save button that says where things stand, with the other ways to
 * save in a menu beside it. When the card has a version from somewhere else, a question drops down
 * under it. `PatchSaveNote` says the rest in a few words.
 */
import { Check, ChevronDown, Save, TriangleAlert } from 'lucide-react'
import { useId, useLayoutEffect, useRef, type KeyboardEvent, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'

import { SAVE_OFF, type PatchConflict, type PatchSaveStatus } from '@/hooks/use-patch-save'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/controls'
import { DiscIcon } from '@/components/ui/disc'
import { RowMenu, type RowMenuItem } from '@/components/ui/row-menu'

/** jsdom lacks the popover API. */
const POPOVER = typeof HTMLElement !== 'undefined' && 'showPopover' in HTMLElement.prototype

const WARNINGS: ReadonlySet<PatchSaveStatus> = new Set(['failed', 'oldFirmware', 'noCard'])

/**
 * Where a patch stands, in a few words. One with no changes has nothing to say, but still tells
 * screen readers why Save is off.
 */
export function PatchSaveNote({
  id,
  status,
  className,
}: {
  id: string
  /** `renamed` is a patch with nothing to save but a name, which the MD-7 doesn't keep. */
  status: PatchSaveStatus | 'renamed'
  className?: string
}) {
  const { t } = useTranslation()
  const warning = status !== 'renamed' && WARNINGS.has(status)
  return (
    <p
      id={id}
      role="status"
      className={cn(
        'flex items-center gap-1.5 text-xs leading-tight',
        warning ? 'text-warning' : status === 'saved' ? 'text-foreground' : 'text-muted-foreground',
        className,
      )}
    >
      {warning && <TriangleAlert size={14} aria-hidden className="shrink-0" />}
      <span className={cn(status === 'unchanged' && 'sr-only')}>
        {t(`patches.save.status.${status}`)}
      </span>
    </p>
  )
}

/**
 * Asks which version to keep. It drops from the button in place of a dialog over the page, and
 * waits: pressing elsewhere doesn't answer it. Escape keeps the card's.
 */
function ConflictQuestion({
  conflict,
  nameOf,
  anchor,
  onKeep,
  onReplace,
}: {
  conflict: PatchConflict
  /** Names the patches, where the screen isn't about one. */
  nameOf: ((index: number) => string) | undefined
  anchor: () => HTMLElement | null
  onKeep: () => void
  onReplace: () => void
}) {
  const { t } = useTranslation()
  const id = useId()
  const panel = useRef<HTMLDivElement>(null)
  const keep = useRef<HTMLButtonElement>(null)
  const { indexes, foreign, folder } = conflict
  const many = indexes.length > 1

  const source = useRef(anchor)
  // Before it's drawn, as the question comes after a wait: no key press can land on Save under it.
  useLayoutEffect(() => {
    // `source` makes the button its anchor.
    if (POPOVER) {
      panel.current?.togglePopover({ force: true, source: source.current() ?? undefined })
    }
    keep.current?.focus()
  }, [])

  const keepOnEscape = (event: KeyboardEvent) => {
    if (event.key === 'Escape') onKeep()
  }
  const body = foreign ? 'foreign' : many ? 'bodyMany' : 'body'
  return (
    <div
      ref={panel}
      popover={POPOVER ? 'manual' : undefined}
      role="dialog"
      aria-labelledby={`${id}-title`}
      aria-describedby={`${id}-body`}
      className="row-menu m-0 w-84 max-w-[calc(100vw-2rem)] rounded-sm border border-border-strong bg-raised p-3 text-sm text-foreground"
    >
      <p id={`${id}-title`} className="font-semibold text-heading">
        {t(`patches.save.conflict.${foreign ? 'foreignTitle' : folder ? 'titleCard' : 'title'}`)}
      </p>
      <p id={`${id}-body`} className="mt-1 text-muted-foreground">
        {t(`patches.save.conflict.${body}`)}
      </p>
      {nameOf && !foreign && (
        <ul className="mt-2 max-h-40 overflow-y-auto">
          {indexes.map((index) => (
            <li key={index}>{nameOf(index)}</li>
          ))}
        </ul>
      )}
      <div className="mt-3 flex flex-wrap justify-end gap-2">
        <Button ref={keep} onKeyDown={keepOnEscape} onClick={onKeep}>
          {t(`patches.save.conflict.${foreign || folder ? 'keepCard' : 'keep'}`)}
        </Button>
        <Button variant="primary" onKeyDown={keepOnEscape} onClick={onReplace}>
          {t(`patches.save.conflict.${many && !foreign ? 'replaceMany' : 'replace'}`)}
        </Button>
      </div>
    </div>
  )
}

/** Every label the button can have, one over another, so a change of words doesn't resize it. */
function Labels({ shown, others }: { shown: string; others: readonly string[] }) {
  return (
    <span className="grid justify-items-center">
      <span className="col-start-1 row-start-1">{shown}</span>
      {others
        .filter((label) => label !== shown)
        .map((label) => (
          <span key={label} aria-hidden className="invisible col-start-1 row-start-1">
            {label}
          </span>
        ))}
    </span>
  )
}

const ICONS: Partial<Record<PatchSaveStatus, ReactNode>> = {
  saving: <DiscIcon turning />,
  saved: <Check size={16} aria-hidden />,
}

export function PatchSaveButton({
  status,
  labels,
  describedBy,
  menu,
  conflict,
  nameOf,
  onSave,
  onKeep,
  onReplace,
}: {
  status: PatchSaveStatus
  /** What the button says now, and what it may say at other times. */
  labels: { shown: string; others: readonly string[] }
  /** The note that says why it's off. */
  describedBy: string
  menu: RowMenuItem[]
  /** What to ask about, while there is something. */
  conflict: PatchConflict | null
  nameOf?: (index: number) => string
  onSave: () => void
  onKeep: () => void
  onReplace: () => void
}) {
  const { t } = useTranslation()
  const button = useRef<HTMLButtonElement>(null)
  // Off, it keeps focus, so a save started from the keyboard doesn't lose the reader's place.
  const off = SAVE_OFF.has(status)
  const variant = off ? 'secondary' : 'primary'
  return (
    <div className="inline-flex shrink-0 items-stretch">
      <Button
        ref={button}
        variant={variant}
        icon={ICONS[status] ?? <Save size={16} aria-hidden />}
        className="relative rounded-r-none focus-visible:z-10 aria-disabled:cursor-not-allowed aria-disabled:opacity-60"
        aria-disabled={off || undefined}
        aria-describedby={describedBy}
        onClick={off ? undefined : onSave}
      >
        <Labels {...labels} />
      </Button>
      <span aria-hidden className={cn('w-px', off ? 'bg-border' : 'bg-on-accent/50')} />
      <RowMenu
        label={t('patches.save.menu')}
        variant={variant}
        icon={<ChevronDown size={16} aria-hidden />}
        className="relative rounded-l-none px-1.5 focus-visible:z-10"
        items={menu}
      />
      {conflict && (
        <ConflictQuestion
          // A new question for other patches, with its own focus.
          key={conflict.indexes.join()}
          conflict={conflict}
          nameOf={nameOf}
          anchor={() => button.current}
          onKeep={() => {
            onKeep()
            button.current?.focus()
          }}
          onReplace={() => {
            button.current?.focus()
            onReplace()
          }}
        />
      )}
    </div>
  )
}
