/**
 * One of the user's own patches, copied from a DX7 library: a row like a factory patch's, whose
 * name folds out its settings and tags, and whose menu can also rename and remove it. It has no
 * patch number, as it isn't on the MD-7.
 */
import { Star, X } from 'lucide-react'
import { Fragment, memo, useId, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { dx7FromHex, type Dx7Voice } from '@/lib/patches/dx7'
import { dx7ToAmy } from '@/lib/patches/dx7-amy'
import { cn } from '@/lib/utils'
import type { TagCount } from '@/lib/workspace/tags'
import type { MyPatch } from '@/lib/workspace/types'
import { AuditionButton } from '@/components/samples/audition-button'
import { RemovableTags } from '@/components/samples/removable-tags'
import { NameDialog } from '@/components/sets/name-dialog'
import { ConfirmDialog } from '@/components/ui/confirm-dialog'
import { Button } from '@/components/ui/controls'
import { IconButton } from '@/components/ui/icon-button'
import { RowMenu } from '@/components/ui/row-menu'
import { ViewTabs } from '@/components/ui/view-tabs'
import { Dx7Editor } from './dx7-editor'
import { PatchTags, PatchTagsDialog } from './patch-tags'

/** The store only hands over patches whose hex reads, so the voice is there. */
const voiceOf = (hex: string): Dx7Voice => dx7FromHex(hex)!

/** The AMY string the browser's synth plays for it. */
export function myPatchWire(patch: MyPatch): string {
  return dx7ToAmy(voiceOf(patch.edit ?? patch.original))
}

type DetailsTab = 'settings' | 'tags'

/** Memoised, so turning one patch's knob doesn't render the rest. */
export const MyPatchRow = memo(function MyPatchRow({
  patch,
  showBank,
  columns,
  foldId,
  playing,
  previewNoteId,
  open,
  knownTags,
  onPlay,
  onStop,
  onToggle,
  onEdit,
  onFavourite,
  onSaveTags,
  onTag,
  onRename,
  onRemove,
}: {
  patch: MyPatch
  showBank: boolean
  /** Columns in the table, so the details can span them all. */
  columns: number
  foldId: string
  playing: boolean
  /** The text saying what Play in the browser is. */
  previewNoteId: string
  open: boolean
  knownTags: readonly TagCount[]
  onPlay: (id: string, wire: string) => void
  onStop: () => void
  onToggle: (id: string) => void
  onEdit: (id: string, voice: Dx7Voice | null) => Promise<boolean>
  onFavourite: (id: string) => Promise<boolean>
  onSaveTags: (id: string, tags: readonly string[]) => Promise<boolean>
  onTag: (id: string, given: string, on: boolean) => Promise<number>
  onRename: (id: string, name: string) => Promise<boolean>
  onRemove: (id: string) => void
}) {
  const { t } = useTranslation()
  const { id, name, tags, favourite } = patch
  const [asking, setAsking] = useState<'tags' | 'rename' | 'remove' | null>(null)
  const [tab, setTab] = useState<DetailsTab>('settings')
  const original = useMemo(() => voiceOf(patch.original), [patch.original])
  const edit = useMemo(() => (patch.edit ? voiceOf(patch.edit) : null), [patch.edit])
  const nameButton = useRef<HTMLButtonElement>(null)
  const tabsId = useId()
  const headingId = useId()
  const detailsId = `${foldId}-${id}`
  const toggle = () => onToggle(id)
  const star = () => void onFavourite(id)
  const tagThis = (given: string, on: boolean) => onTag(id, given, on)
  return (
    <Fragment>
      <tr
        className={cn(
          'transition-colors',
          playing ? 'bg-accent/10' : open ? 'bg-tone-patches-wash' : 'hover:bg-surface',
        )}
      >
        <td className="px-2 py-1">
          <Button
            variant="quiet"
            className="px-1.5"
            aria-pressed={favourite}
            aria-label={t('patches.favourite', { name })}
            icon={
              <Star
                size={16}
                aria-hidden
                className={favourite ? 'fill-glow text-glow' : 'text-muted-foreground'}
              />
            }
            onClick={star}
          />
        </td>
        <td className="px-2 py-1">
          <AuditionButton
            playing={playing}
            label={t('patches.preview', { name })}
            describedBy={previewNoteId}
            onPlay={() => onPlay(id, myPatchWire(patch))}
            onStop={onStop}
          />
        </td>
        <th
          scope="row"
          className="px-2 py-1.5 font-mono text-base font-normal text-muted-foreground"
        >
          <span aria-hidden title={t('patches.mine.noNumber')}>
            –
          </span>
          <span className="sr-only">{t('patches.mine.noNumber')}</span>
        </th>
        <td className="max-w-0 px-2 py-1.5">
          <span className="flex items-center gap-2">
            <button
              ref={nameButton}
              type="button"
              aria-label={t('patches.open', { name })}
              aria-expanded={open}
              aria-controls={open ? detailsId : undefined}
              onClick={toggle}
              className="block max-w-full cursor-pointer truncate rounded-xs text-left text-heading underline-offset-2 hover:underline"
            >
              {name}
            </button>
            {edit && (
              <span className="shrink-0 rounded-xs border border-border-strong px-1 font-display text-[10px] tracking-[0.14em] text-muted-foreground uppercase">
                {t('patches.edited')}
              </span>
            )}
          </span>
          {/* The open Tags tab shows the chips instead, so there's one button per tag. */}
          {!(open && tab === 'tags') && (
            <RemovableTags
              tags={tags}
              label={t('patches.tagsFor', { name })}
              removeLabel={(tag) => t('patches.untagOne', { tag, name })}
              onRemove={(tag) => void tagThis(tag, false)}
              className="mt-1"
            />
          )}
          {asking === 'tags' && (
            <PatchTagsDialog
              name={name}
              tags={tags}
              known={knownTags}
              onTag={tagThis}
              onClose={() => setAsking(null)}
            />
          )}
          {asking === 'rename' && (
            <NameDialog
              title={t('patches.mine.renameTitle', { name })}
              initial={name}
              onSave={(next) => {
                setAsking(null)
                void onRename(id, next)
              }}
              onCancel={() => setAsking(null)}
            />
          )}
          <ConfirmDialog
            open={asking === 'remove'}
            title={t('patches.mine.removeTitle', { name })}
            confirmLabel={t('patches.mine.removeConfirm')}
            closeLabel={t('common.close')}
            onCancel={() => setAsking(null)}
            onConfirm={() => {
              setAsking(null)
              onRemove(id)
            }}
          >
            {t('patches.mine.removeBody')}
          </ConfirmDialog>
        </td>
        {showBank && (
          <td className="px-2 py-1.5 text-xs whitespace-nowrap text-muted-foreground">
            {t('patches.bank.mine')}
          </td>
        )}
        <td className="px-2 py-1 text-right">
          <RowMenu
            label={t('patches.menu', { name })}
            items={[
              open && tab === 'settings'
                ? { label: t('patches.action.hideSettings'), onSelect: toggle }
                : {
                    label: t('patches.action.showSettings'),
                    onSelect: () => {
                      setTab('settings')
                      if (!open) toggle()
                    },
                  },
              { label: t('tagPicker.button'), onSelect: () => setAsking('tags') },
              ...(tags.length > 0
                ? [
                    {
                      label: t('patches.action.clearTags'),
                      onSelect: () => void onSaveTags(id, []),
                    },
                  ]
                : []),
              {
                label: favourite ? t('patches.action.unfavourite') : t('patches.action.favourite'),
                onSelect: star,
              },
              { label: t('patches.mine.rename'), onSelect: () => setAsking('rename') },
              {
                label: t('patches.mine.remove'),
                onSelect: () => setAsking('remove'),
                danger: true,
              },
            ]}
          />
        </td>
      </tr>
      {open && (
        <tr id={detailsId} className="bg-tone-patches-wash">
          <td colSpan={columns} className="px-2 pt-1 pb-3">
            <section aria-labelledby={headingId} className="flex flex-col">
              <header className="mb-3 flex items-center gap-4">
                <h3 id={headingId} className="sr-only">
                  {t('patches.detailsOf', { name })}
                </h3>
                <ViewTabs
                  label={t('patches.detailsTabs')}
                  idBase={tabsId}
                  value={tab}
                  onChange={setTab}
                  items={(['settings', 'tags'] as const).map((item) => ({
                    id: item,
                    label: t(`patches.tab.${item}`),
                  }))}
                />
                <IconButton
                  variant="quiet"
                  size="icon"
                  className="ml-auto"
                  label={t('patches.closeDetailsOf', { name })}
                  icon={<X size={16} aria-hidden />}
                  onClick={() => {
                    toggle()
                    nameButton.current?.focus()
                  }}
                />
              </header>
              <div
                role="tabpanel"
                id={`${tabsId}-${tab}-panel`}
                aria-labelledby={`${tabsId}-${tab}`}
                className="flex flex-col"
              >
                {tab === 'settings' ? (
                  <Dx7Editor
                    original={original}
                    copied
                    name={name}
                    edit={edit}
                    onChange={(voice) => void onEdit(id, voice)}
                  />
                ) : (
                  <PatchTags name={name} tags={tags} known={knownTags} onTag={tagThis} />
                )}
              </div>
            </section>
          </td>
        </tr>
      )}
    </Fragment>
  )
})
