/**
 * The tag picker (docs/plan/tagging.md §4.1), the one way to add tags: a New tag field that filters
 * the Library's tags as you type and adds a new one on Enter, and a tick box for each tag that is
 * ticked when every target has it, mixed when some do, and puts it on or takes it off them all.
 * `TagsPopover` opens it from a Tags… button beside the samples; `TagsDialog` (tags-dialog.tsx)
 * opens it from a menu.
 */
import { Plus, Tag } from 'lucide-react'
import {
  useEffect,
  useId,
  useRef,
  useState,
  type FocusEventHandler,
  type KeyboardEvent,
  type ReactNode,
  type RefObject,
} from 'react'
import { flushSync } from 'react-dom'
import { useTranslation } from 'react-i18next'

import { useRovingFocus } from '@/hooks/use-roving-focus'
import { cn } from '@/lib/utils'
import { tagKey } from '@/lib/workspace/samples-shared'
import { tagStates, type TagCount, type TagState } from '@/lib/workspace/tags'
import type { LibrarySample } from '@/lib/workspace/types'
import { Button, inputClass, type ButtonVariant } from '@/components/ui/controls'

/** The native popover gives light dismiss, Escape and focus return; jsdom lacks it, so tests toggle it. */
const POPOVER = typeof HTMLElement !== 'undefined' && 'showPopover' in HTMLElement.prototype

/** Puts a tag on (or takes it off) every target; resolves to how many samples changed. */
export type TagAction = (tag: string, on: boolean) => Promise<number>

/** What the picker says once a tag went on or came off `count` targets. */
export type TagReport = (tag: string, on: boolean, count: number) => string

function TagBox({
  tag,
  state,
  roving,
  onChange,
}: {
  tag: string
  state: TagState
  roving: ReturnType<ReturnType<typeof useRovingFocus>['item']>
  onChange: (on: boolean) => void
}) {
  const box = useRef<HTMLInputElement>(null)
  useEffect(() => {
    if (box.current) box.current.indeterminate = state === 'some'
  })
  return (
    <label className="flex items-center gap-2 rounded-xs px-2 py-1 hover:bg-raised-hover has-focus-visible:outline-2 has-focus-visible:outline-glow">
      <input
        ref={(element) => {
          box.current = element
          roving.ref(element)
        }}
        type="checkbox"
        className="size-4 accent-accent"
        tabIndex={roving.tabIndex}
        onFocus={roving.onFocus}
        onKeyDown={roving.onKeyDown}
        checked={state === 'all'}
        // A mixed box puts the tag on them all, as most tick-box menus do.
        onChange={() => onChange(state !== 'all')}
      />
      <span className="truncate">{tag}</span>
    </label>
  )
}

export function TagPicker({
  targets,
  tags,
  busy = false,
  onTag,
  field,
  report,
}: {
  targets: readonly Pick<LibrarySample, 'tags'>[]
  /** Every tag in the Library. */
  tags: readonly TagCount[]
  /** True while something else is changing the targets. */
  busy?: boolean | undefined
  onTag: TagAction
  /** The New tag field, for the owner to focus. */
  field?: RefObject<HTMLInputElement | null>
  /** What to say after a change, for targets that aren't samples; counts samples by default. */
  report?: TagReport
}) {
  const { t } = useTranslation()
  const id = useId()
  const [text, setText] = useState('')
  const [working, setWorking] = useState(false)
  const [said, setSaid] = useState('')
  const listed = tagStates(tags, targets, text)
  const roving = useRovingFocus(listed.length)
  const typed = text.trim()
  const exact = typed ? listed.find(({ tag }) => tagKey(tag) === tagKey(typed)) : undefined

  const apply = async (tag: string, on: boolean) => {
    if (busy || working) return
    setWorking(true)
    const count = await onTag(tag, on).finally(() => setWorking(false))
    const name = tag.trim()
    setSaid(
      report?.(name, on, count) ??
        t(on ? 'library.bulk.tagged' : 'library.bulk.untagged', { count, tag: name }),
    )
  }

  const addTyped = async () => {
    if (!typed || busy || working) return
    // Cleared at once, so the next tag can be typed while this one is saved.
    setText('')
    await apply(exact?.tag ?? typed, true)
  }

  const onFieldKey = (event: KeyboardEvent) => {
    if (event.key === 'Enter') {
      event.preventDefault()
      void addTyped()
    } else if (event.key === 'ArrowDown' && listed.length > 0) {
      event.preventDefault()
      roving.focus(0)
    }
  }

  return (
    <div className="flex flex-col gap-2 text-sm">
      <input
        ref={field}
        type="text"
        aria-label={t('tagPicker.field')}
        aria-describedby={`${id}-hint`}
        className={cn(inputClass, 'w-full')}
        value={text}
        onChange={(event) => setText(event.target.value)}
        onKeyDown={onFieldKey}
      />
      <p id={`${id}-hint`} className="text-xs text-muted-foreground">
        {t('tagPicker.hint')}
      </p>
      {typed && !exact && (
        <Button
          variant="quiet"
          className="self-start px-1.5"
          icon={<Plus size={14} aria-hidden />}
          onClick={() => void addTyped()}
        >
          {t('tagPicker.add', { tag: typed })}
        </Button>
      )}
      {listed.length > 0 ? (
        <fieldset className="flex max-h-60 flex-col overflow-y-auto">
          <legend className="sr-only">{t('tagPicker.list')}</legend>
          {listed.map(({ tag, state }, index) => (
            <TagBox
              key={tagKey(tag)}
              tag={tag}
              state={state}
              roving={roving.item(index)}
              onChange={(on) => void apply(tag, on)}
            />
          ))}
        </fieldset>
      ) : (
        !typed && <p className="text-xs text-muted-foreground">{t('tagPicker.none')}</p>
      )}
      <p role="status" className="text-xs text-muted-foreground">
        {said}
      </p>
    </div>
  )
}

interface TagsPopoverButtonProps {
  /** Who the tags are for, such as "Tags for Kick 1": the popover's name, and the button's. */
  label: string
  /** The button's text; Tags… by default. */
  text?: string
  variant?: ButtonVariant
  className?: string | undefined
  /** A roving tab stop's props for the button, or its own `tabIndex`. */
  triggerProps?:
    { tabIndex: number; 'data-roving'?: string; onFocus?: FocusEventHandler } | undefined
}

/**
 * The Tags… button and its popover. `children` gives the picker, which is there only while the
 * popover is open: a long list of rows stays cheap, and each opening starts afresh.
 */
export function TagsPopoverButton({
  label,
  text,
  variant = 'secondary',
  className,
  triggerProps,
  children,
}: TagsPopoverButtonProps & {
  /** The picker, given the ref for its New tag field. */
  children: (field: RefObject<HTMLInputElement | null>) => ReactNode
}) {
  const { t } = useTranslation()
  const id = useId()
  const field = useRef<HTMLInputElement>(null)
  const [open, setOpen] = useState(false)
  const shown = text ?? t('tagPicker.button')

  // jsdom has no popover, so no toggle event: focus the field once the state opens it.
  useEffect(() => {
    if (open && !POPOVER) field.current?.focus()
  }, [open])

  return (
    <>
      <Button
        variant={variant}
        className={className}
        icon={<Tag size={14} aria-hidden />}
        aria-label={text === undefined ? label : undefined}
        aria-expanded={open}
        aria-controls={id}
        popoverTarget={POPOVER ? id : undefined}
        onClick={POPOVER ? undefined : () => setOpen(!open)}
        {...triggerProps}
      >
        {shown}
      </Button>
      <div
        id={id}
        popover={POPOVER ? 'auto' : undefined}
        hidden={!POPOVER && !open}
        role="dialog"
        aria-label={label}
        onBeforeToggle={(event) => {
          // Rendered before it shows, so it's placed at its full size.
          if (event.newState === 'open') flushSync(() => setOpen(true))
        }}
        onToggle={(event) => {
          const opened = event.newState === 'open'
          setOpen(opened)
          // The field is there by now, so it takes the first key pressed after opening.
          if (opened) field.current?.focus()
        }}
        className="row-menu m-0 w-64 rounded-sm border border-border-strong bg-raised p-2 text-sm text-foreground"
      >
        {open && children(field)}
      </div>
    </>
  )
}

export function TagsPopover({
  targets,
  tags,
  busy,
  onTag,
  ...button
}: TagsPopoverButtonProps & {
  targets: readonly Pick<LibrarySample, 'tags'>[]
  /** Every tag in the Library. */
  tags: readonly TagCount[]
  busy?: boolean | undefined
  onTag: TagAction
}) {
  return (
    <TagsPopoverButton {...button}>
      {(field) => (
        <TagPicker targets={targets} tags={tags} busy={busy} onTag={onTag} field={field} />
      )}
    </TagsPopoverButton>
  )
}
