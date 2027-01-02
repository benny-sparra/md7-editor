/**
 * A synth patch's editor, in place of the list on the Synth screen: a bar that stays at the top as
 * the page scrolls, every setting, then the same keys as the list has, to hear it with. The bar
 * steps through the patches, renames one, resets one (and takes that back), and saves it to the MD-7.
 */
import { ArrowLeft, ChevronLeft, ChevronRight, RotateCcw, Undo2 } from 'lucide-react'
import { useEffect, useId, useRef, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'

import type { PatchSave } from '@/hooks/use-patch-save'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/controls'
import { IconButton } from '@/components/ui/icon-button'
import { InfoTip } from '@/components/ui/info-tip'
import { PatchName } from './patch-name'
import { PatchSaveButton, PatchSaveNote } from './patch-save'

export function PatchEditor({
  index,
  name,
  facts,
  silent,
  art,
  save,
  reset,
  renamed,
  onRename,
  onStep,
  onBack,
  keys,
  children,
}: {
  index: number
  name: string
  /** What the line under the name says: its bank, its number and whether it's edited. */
  facts: readonly string[]
  /** Why it makes no sound, if it doesn't. */
  silent: string | null
  art: ReactNode
  save: PatchSave
  /** Goes back to the factory's name and settings, or undoes that. Null when it's as the factory made it. */
  reset: { undo: boolean; run: () => void } | null
  /** It has a name of the user's own, which the MD-7 has nowhere to keep. */
  renamed: boolean
  /** Gives it another name. */
  onRename: (name: string) => void
  onStep: (by: -1 | 1) => void
  onBack: () => void
  keys: ReactNode
  /** The settings. */
  children: ReactNode
}) {
  const { t } = useTranslation()
  const headingId = useId()
  const noteId = useId()
  const resetId = useId()
  const heading = useRef<HTMLHeadingElement>(null)
  // As on a new page. Clear of the buttons too, so Space and the computer keys play straight away.
  useEffect(() => heading.current?.focus({ preventScroll: true }), [])

  const status = save.statusOf(index)
  const note = renamed && status === 'unchanged' ? 'renamed' : status
  const label = (state: typeof status) =>
    state === 'saving' || state === 'saved'
      ? t(`patches.save.${state}`)
      : state === 'failed' || state === 'noCard'
        ? t('patches.save.again')
        : t('patches.save.button')
  const { conflict } = save
  const asked = conflict?.indexes.includes(index) ? { ...conflict, indexes: [index] } : null
  const resetText = reset?.undo ? t('patches.editor.undoReset') : t('patches.editor.reset')

  return (
    <section aria-labelledby={headingId} className="flex flex-1 flex-col gap-2">
      <header
        data-sticky-header="tall"
        className="sticky top-0 z-20 grid grid-cols-[auto_auto_minmax(0,1fr)] items-center gap-x-3 gap-y-2 rounded-sm border border-border bg-surface px-3 py-2 shadow-[0_8px_16px_rgb(0_0_0/0.35)] [view-transition-name:patch-panel] max-sm:px-2 sm:flex sm:flex-wrap xl:flex-nowrap"
      >
        <Button
          variant="quiet"
          className="max-sm:row-span-2"
          icon={<ArrowLeft size={18} aria-hidden />}
          onClick={onBack}
        >
          <span className="max-sm:sr-only">{t('patches.list')}</span>
        </Button>
        <span aria-hidden className="h-8 w-px bg-border max-sm:hidden" />
        <div className="flex gap-1 max-sm:row-span-2">
          {([-1, 1] as const).map((by) => (
            <IconButton
              key={by}
              variant="secondary"
              size="icon"
              className="size-9"
              label={t(by < 0 ? 'patches.now.previous' : 'patches.now.next')}
              icon={
                by < 0 ? (
                  <ChevronLeft size={18} aria-hidden />
                ) : (
                  <ChevronRight size={18} aria-hidden />
                )
              }
              onClick={() => onStep(by)}
            />
          ))}
        </div>
        {/* One width whatever the name, so the wave after it stays where it is. */}
        <div className="min-w-0 sm:max-xl:w-96 xl:w-64 xl:shrink-0">
          <PatchName
            key={index}
            headingRef={heading}
            headingId={headingId}
            name={name}
            onRename={onRename}
          >
            {silent && (
              <InfoTip hover tone="warning" label={t('patches.silent.why', { name })}>
                {silent}
              </InfoTip>
            )}
          </PatchName>
          <p className="truncate text-xs text-muted-foreground max-sm:hidden">
            {facts.join(' · ')}
          </p>
        </div>
        <div aria-hidden className="relative h-10 max-w-36 min-w-12 flex-1 max-xl:hidden">
          {art}
        </div>
        {/* Between a phone and a wide window, what follows goes on a line of its own. */}
        <span aria-hidden className="hidden w-full sm:max-xl:block" />
        {/* Two lines' room, so longer words move nothing. */}
        <PatchSaveNote
          id={noteId}
          status={note}
          className="max-sm:col-start-3 max-sm:min-h-8 sm:max-xl:mr-auto xl:ml-auto xl:w-44 xl:shrink-0 xl:justify-end xl:text-right"
        />
        <div className="flex shrink-0 items-center gap-x-3 max-sm:col-span-3 max-sm:flex-wrap max-sm:justify-between max-sm:gap-x-2 max-sm:gap-y-2">
          <Button
            variant="quiet"
            className={cn('max-sm:px-0', !reset && 'invisible')}
            aria-describedby={resetId}
            onClick={reset?.run}
          >
            {/* Both labels, so changing from one to the other resizes nothing. */}
            <span className="grid justify-items-start sm:justify-items-end">
              <span className="col-start-1 row-start-1 flex items-center gap-2">
                {reset?.undo ? (
                  <Undo2 size={15} aria-hidden />
                ) : (
                  <RotateCcw size={15} aria-hidden />
                )}
                {resetText}
              </span>
              <span
                aria-hidden
                className="invisible col-start-1 row-start-1 flex items-center gap-2"
              >
                <Undo2 size={15} />
                {t('patches.editor.undoReset')}
              </span>
            </span>
          </Button>
          <span id={resetId} hidden>
            {t(reset?.undo ? 'patches.editor.undoHint' : 'patches.editor.resetHint')}
          </span>
          <PatchSaveButton
            status={status}
            labels={{
              shown: label(status),
              others: (['unsaved', 'saving', 'saved', 'failed'] as const).map(label),
            }}
            describedBy={noteId}
            menu={[
              {
                label: t('patches.save.folder'),
                onSelect: () => void save.save([index], { folder: true }),
                ...(status === 'saving' || status === 'busy'
                  ? { disabled: true, description: t('errors.card.busy') }
                  : status === 'unchanged' && {
                      disabled: true,
                      description: t(`patches.save.status.${note}`),
                    }),
              },
            ]}
            conflict={asked}
            onSave={() => void save.save([index])}
            onKeep={() => save.keep([index])}
            onReplace={() =>
              void save.save([index], { replace: true, folder: asked?.folder ?? false })
            }
          />
        </div>
      </header>
      <div className="[view-transition-name:patch-settings]">{children}</div>
      <div className="overflow-clip rounded-sm border border-border bg-surface">{keys}</div>
    </section>
  )
}
