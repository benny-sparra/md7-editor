/**
 * The tag manager (docs/plan/tagging.md §4): a modal dialog listing every Library tag with how many
 * samples carry it, to rename, merge or delete one on every sample. Tags that look like the same
 * tag spelled differently are offered as merges; nothing merges until the user picks one.
 */
import type { TFunction } from 'i18next'
import { Merge, Pencil, Trash2, X } from 'lucide-react'
import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react'
import { useTranslation } from 'react-i18next'

import { useTagManager, type TagChange, type TagManagerState } from '@/hooks/use-tag-manager'
import { cn } from '@/lib/utils'
import { tagKey } from '@/lib/workspace/samples-shared'
import { findLikelyDuplicates, type TagCount } from '@/lib/workspace/tags'
import { errorMessage, tKey } from '@/components/messages'
import { ConfirmDialog } from '@/components/ui/confirm-dialog'
import { Button, Notice, inputClass } from '@/components/ui/controls'

interface TagManagerProps {
  tags: readonly TagCount[]
  /** After each change, done (`complete`) or stopped by a failure. */
  onChanged: (change: TagChange, complete: boolean) => Promise<void> | void
  onClose: () => void
}

const sectionLabel = 'mb-2 text-xs font-medium tracking-widest text-muted-foreground uppercase'

/** What the status line says: the change running, or the last one done. */
function statusText(t: TFunction, { running, finished }: TagManagerState): string {
  if (running) {
    return tKey(t, `tagManager.running.${running.kind}`, {
      tag: running.tag,
      to: running.kind === 'delete' ? '' : running.to,
      done: running.done,
      total: running.total,
    })
  }
  if (finished) {
    return tKey(t, `tagManager.done.${finished.kind}`, {
      tag: finished.tag,
      to: finished.kind === 'delete' ? '' : finished.to,
      count: finished.count,
    })
  }
  return ''
}

export function TagManager({ tags, onChanged, onClose }: TagManagerProps) {
  const { t, i18n } = useTranslation()
  const id = useId()
  const dialog = useRef<HTMLDialogElement>(null)
  const radios = useRef<(HTMLInputElement | null)[]>([])
  const { state, actions } = useTagManager(onChanged)
  const [pickedKey, setPickedKey] = useState<string | null>(null)
  const [name, setName] = useState<{ for: string; value: string } | null>(null)
  const [confirming, setConfirming] = useState(false)
  const busy = state.running !== null

  useEffect(() => {
    const element = dialog.current
    if (!element || element.open) return
    // jsdom has no showModal.
    if (element.showModal) element.showModal()
    else element.setAttribute('open', '')
  }, [])

  const picked = tags.find(({ tag }) => tagKey(tag) === pickedKey) ?? tags[0]
  const pickedIndex = picked ? tags.indexOf(picked) : -1
  const newName = picked && name?.for === tagKey(picked.tag) ? name.value : (picked?.tag ?? '')
  const trimmed = newName.trim()
  // Renaming onto another tag that exists merges the two.
  const onto =
    picked && tagKey(trimmed) !== tagKey(picked.tag)
      ? tags.find(({ tag }) => tagKey(tag) === tagKey(trimmed))
      : undefined
  const unchanged = !picked || trimmed === '' || trimmed === picked.tag
  const duplicates = findLikelyDuplicates(tags)
  const count = (value: number) => new Intl.NumberFormat(i18n.language).format(value)

  const close = () => {
    dialog.current?.close?.()
    onClose()
  }

  const run = async (change: TagChange) => {
    if (await actions.apply(change)) {
      setPickedKey(change.kind === 'delete' ? null : tagKey(change.to))
      setName(null)
    }
  }

  const rename = () => {
    if (!picked || unchanged) return
    void run(
      onto
        ? { kind: 'merge', tag: picked.tag, to: onto.tag }
        : { kind: 'rename', tag: picked.tag, to: trimmed },
    )
  }

  /** Home and End for the tag list; the browser moves radios with the arrow keys. */
  const jump = (event: KeyboardEvent) => {
    const to = { Home: 0, End: tags.length - 1 }[event.key]
    if (to === undefined) return
    event.preventDefault()
    setPickedKey(tagKey(tags[to].tag))
    radios.current[to]?.focus()
  }

  return (
    <dialog
      ref={dialog}
      aria-labelledby={`${id}-title`}
      onClose={onClose}
      className="m-auto w-[min(36rem,calc(100vw-1rem))] rounded-sm border border-black/60 bg-surface p-0 text-foreground shadow-[0_18px_40px_rgb(0_0_0/0.55)] backdrop:bg-black/60"
    >
      <div className="flex items-center gap-2 border-b border-border chrome py-1.5 pr-1.5 pl-4">
        <h2 id={`${id}-title`} className="text-base text-chrome-ink">
          {t('tagManager.title')}
        </h2>
        <Button
          variant="quietOnChrome"
          className="ml-auto px-1.5"
          aria-label={t('common.close')}
          icon={<X size={16} aria-hidden />}
          onClick={close}
        />
      </div>

      <div className="flex flex-col gap-4 p-4">
        <p role="status" className="text-sm text-muted-foreground empty:sr-only">
          {statusText(t, state) || null}
        </p>
        {state.error && (
          <Notice tone="error" role="alert">
            {errorMessage(t, state.error)}
          </Notice>
        )}

        {tags.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t('tagManager.empty')}</p>
        ) : (
          <>
            {duplicates.length > 0 && (
              <section aria-labelledby={`${id}-dupes`}>
                <h3 id={`${id}-dupes`} className={sectionLabel}>
                  {t('tagManager.duplicates')}
                </h3>
                <p className="mb-2 text-xs text-muted-foreground">
                  {t('tagManager.duplicatesHint')}
                </p>
                <ul className="flex flex-col gap-2">
                  {duplicates.map(([into, ...others]) => (
                    <li key={tagKey(into.tag)} className="flex flex-wrap items-center gap-2">
                      <span className="min-w-0 text-sm">
                        {[into, ...others]
                          .map(({ tag, count: uses }) =>
                            t('tagManager.tagWithCount', { tag, count: count(uses) }),
                          )
                          .join(', ')}
                      </span>
                      {others.map(({ tag }) => (
                        <Button
                          key={tagKey(tag)}
                          icon={<Merge size={14} aria-hidden />}
                          disabled={busy}
                          onClick={() => void run({ kind: 'merge', tag, to: into.tag })}
                        >
                          {t('tagManager.mergeInto', { tag, to: into.tag })}
                        </Button>
                      ))}
                    </li>
                  ))}
                </ul>
              </section>
            )}

            <fieldset className="min-w-0">
              <legend className={sectionLabel}>{t('tagManager.all')}</legend>
              <div className="-mx-1 flex max-h-64 flex-col gap-0.5 overflow-y-auto p-1">
                {tags.map(({ tag, count: uses }, index) => (
                  <label
                    key={tagKey(tag)}
                    className={cn(
                      'flex cursor-pointer items-center gap-2 rounded-sm px-2 py-1 text-sm has-focus-visible:outline-2 has-focus-visible:outline-glow',
                      index === pickedIndex ? 'bg-raised' : 'hover:bg-raised',
                    )}
                  >
                    <input
                      ref={(element) => {
                        radios.current[index] = element
                      }}
                      type="radio"
                      name={`${id}-tag`}
                      className="sr-only"
                      checked={index === pickedIndex}
                      onChange={() => setPickedKey(tagKey(tag))}
                      onKeyDown={jump}
                    />
                    <span className="min-w-0 flex-1 truncate text-heading">{tag}</span>
                    <span className="text-xs text-muted-foreground">
                      {t('library.chips.samples', { count: uses })}
                    </span>
                  </label>
                ))}
              </div>
            </fieldset>

            {picked && (
              <section
                aria-labelledby={`${id}-picked`}
                className="flex flex-col gap-2 border-t border-border pt-4"
              >
                <h3 id={`${id}-picked`} className={sectionLabel}>
                  {t('tagManager.picked', { tag: picked.tag })}
                </h3>
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    type="text"
                    aria-label={t('tagManager.newName', { tag: picked.tag })}
                    className={`${inputClass} min-w-0 flex-1`}
                    value={newName}
                    disabled={busy}
                    onChange={(event) =>
                      setName({ for: tagKey(picked.tag), value: event.target.value })
                    }
                    onKeyDown={(event) => {
                      if (event.key === 'Enter') rename()
                    }}
                  />
                  <Button
                    icon={onto ? <Merge size={14} aria-hidden /> : <Pencil size={14} aria-hidden />}
                    disabled={busy || unchanged}
                    aria-describedby={unchanged ? `${id}-rename-why` : undefined}
                    onClick={rename}
                  >
                    {onto
                      ? t('tagManager.mergeInto', { tag: picked.tag, to: onto.tag })
                      : t('tagManager.rename')}
                  </Button>
                  <span id={`${id}-rename-why`} hidden>
                    {t('tagManager.renameHint')}
                  </span>
                </div>
                {onto && (
                  <p className="text-xs text-muted-foreground">
                    {t('tagManager.mergeHint', { tag: picked.tag, to: onto.tag })}
                  </p>
                )}
                <div>
                  <Button
                    icon={<Trash2 size={14} aria-hidden />}
                    disabled={busy}
                    onClick={() => setConfirming(true)}
                  >
                    {t('tagManager.delete', { tag: picked.tag })}
                  </Button>
                </div>
              </section>
            )}
          </>
        )}
      </div>

      <ConfirmDialog
        open={confirming && picked !== undefined}
        title={t('tagManager.deleteTitle', { tag: picked?.tag ?? '' })}
        confirmLabel={t('tagManager.deleteConfirm')}
        closeLabel={t('common.close')}
        onCancel={() => setConfirming(false)}
        onConfirm={() => {
          setConfirming(false)
          if (picked) void run({ kind: 'delete', tag: picked.tag })
        }}
      >
        {t('tagManager.deleteBody', { tag: picked?.tag ?? '', count: picked?.count ?? 0 })}
      </ConfirmDialog>
    </dialog>
  )
}
