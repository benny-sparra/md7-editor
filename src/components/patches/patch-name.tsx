/**
 * The name in a patch editor's bar, which can be changed there: the pencil beside it, or a
 * double-click on it, makes the name itself the field. Enter or leaving it keeps what was typed, and
 * Escape doesn't. A name can't be empty: Enter waits for one, and leaving the field keeps the old one.
 * All of it fills the width it's given, so neither a name's length nor changing it moves anything.
 */
import { Pencil } from 'lucide-react'
import { useEffect, useRef, useState, type ReactNode, type Ref } from 'react'
import { useTranslation } from 'react-i18next'

import { PATCH_NAME_MAX, tidyPatchName } from '@/lib/patches/name'
import { cn } from '@/lib/utils'
import { IconButton } from '@/components/ui/icon-button'

const NAME = 'font-display text-xl leading-tight font-bold text-heading'

export function PatchName({
  headingRef,
  headingId,
  name,
  onRename,
  children,
}: {
  headingRef: Ref<HTMLHeadingElement>
  headingId: string
  name: string
  onRename: (name: string) => void
  /** What goes between the name and the pencil. */
  children?: ReactNode
}) {
  const { t } = useTranslation()
  const [draft, setDraft] = useState<string | null>(null)
  const field = useRef<HTMLInputElement>(null)
  const pencil = useRef<HTMLButtonElement>(null)
  const editing = draft !== null
  const empty = draft !== null && tidyPatchName(draft) === ''
  // Moving focus off the field ends the edit too, which Enter and Escape have already done.
  const open = useRef(false)

  useEffect(() => {
    if (!editing) return
    field.current?.focus()
    field.current?.select()
  }, [editing])

  const edit = () => {
    open.current = true
    setDraft(name)
  }
  const end = (keep: boolean) => {
    if (!open.current || draft === null) return
    open.current = false
    if (keep && !empty && draft !== name) onRename(draft)
    setDraft(null)
  }

  return (
    <div className="flex items-center gap-1.5">
      <div className="relative min-w-0 flex-1">
        {/* While the name is being changed this only holds its place. */}
        <h2
          ref={headingRef}
          id={headingId}
          tabIndex={-1}
          title={name}
          className={cn(
            NAME,
            'truncate outline-none [view-transition-name:patch-name]',
            editing && 'invisible',
          )}
        >
          <span onDoubleClick={edit}>{name}</span>
        </h2>
        {editing && (
          // Set as the heading is and laid over it, so the name doesn't move. The line under it
          // marks the field.
          <input
            ref={field}
            className={cn(
              NAME,
              'absolute inset-0 w-full tracking-[0.03em] uppercase outline-none',
              empty ? 'shadow-[0_2px_0_var(--color-error)]' : 'shadow-[0_2px_0_var(--color-glow)]',
            )}
            aria-label={t('patches.editor.name')}
            value={draft}
            maxLength={PATCH_NAME_MAX}
            required
            aria-invalid={empty}
            autoComplete="off"
            spellCheck={false}
            onChange={(event) => setDraft(event.target.value)}
            onKeyDown={(event) => {
              // Enter and Escape can belong to an input method's own list.
              if (event.nativeEvent.isComposing) return
              if (event.key === 'Enter' || event.key === 'Escape') {
                event.preventDefault()
                event.stopPropagation()
                if (event.key === 'Enter' && empty) return
                end(event.key === 'Enter')
                pencil.current?.focus({ preventScroll: true })
              }
            }}
            onBlur={() => end(true)}
          />
        )}
      </div>
      {children}
      <IconButton
        ref={pencil}
        variant="quiet"
        size="icon"
        tooltip={false}
        className="size-6 shrink-0"
        label={t('patches.editor.rename', { name })}
        icon={<Pencil size={14} aria-hidden />}
        // Pressed again it ends the edit, so the field keeps focus until then.
        onMouseDown={(event) => editing && event.preventDefault()}
        onClick={editing ? () => end(true) : edit}
      />
    </div>
  )
}
