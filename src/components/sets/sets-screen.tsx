/**
 * The Sets screen, the editor's home (docs/plan/sets-build.md §2): every Set with its size and
 * history, the actions that make, rename, copy, delete and export them, the active Set's checks and
 * saved versions, and beside them the SD card, which a Set is applied to or imported from.
 */
import {
  Copy,
  Download,
  HardDriveUpload,
  Import,
  Pencil,
  Plus,
  SlidersHorizontal,
  Trash2,
  Undo2,
} from 'lucide-react'
import { useId, useState } from 'react'
import { useTranslation } from 'react-i18next'

import type { CardController } from '@/hooks/use-card'
import type { SetController } from '@/hooks/use-set'
import type { SetsController } from '@/hooks/use-sets'
import type { SetRecord, SetVersion } from '@/lib/sets/types'
import { cn } from '@/lib/utils'
import { useTimeFormat } from '@/components/card/card-backup'
import { CardSection } from '@/components/card/card-section'
import { IssueList, setFixes } from '@/components/card/issue-list'
import { errorMessage } from '@/components/messages'
import { ConfirmDialog } from '@/components/ui/confirm-dialog'
import { Button, Notice, Panel } from '@/components/ui/controls'
import { DiscIcon } from '@/components/ui/disc'
import { Md7Wireframe } from '@/components/shell/md7-wireframe'
import { NameDialog } from './name-dialog'

type Naming =
  { kind: 'create' } | { kind: 'rename'; set: SetRecord } | { kind: 'duplicate'; set: SetRecord }

/**
 * The screen's first panel: the MD-7 drawing on a platter's grooves beside what a Set is and the
 * three things you do with one. The drawing is decoration only.
 */
function SetsHero() {
  const { t } = useTranslation()
  const steps = [
    { key: 'build', icon: SlidersHorizontal },
    { key: 'apply', icon: HardDriveUpload },
    { key: 'import', icon: Import },
  ] as const
  return (
    <section
      aria-labelledby="sets-title"
      className="grid items-center overflow-hidden rounded-sm border border-border bg-surface md:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)]"
    >
      <div aria-hidden className="relative h-56 min-w-0 overflow-hidden sm:h-72">
        <span className="absolute top-1/2 left-1/2 size-[34rem] -translate-x-1/2 -translate-y-1/2 chrome-grooves motion-safe:animate-groove-pulse" />
        <Md7Wireframe weight={1.6} className="absolute inset-0 size-full" />
      </div>
      <div className="flex min-w-0 flex-col gap-5 p-6">
        <div>
          <h2 id="sets-title" className="font-display text-2xl font-bold text-heading sm:text-3xl">
            {t('sets.hero.welcome')}
          </h2>
          <p className="mt-2 max-w-prose text-base text-heading">{t('sets.hero.lead')}</p>
          <p className="mt-3 max-w-prose text-sm">{t('sets.hero.body')}</p>
        </div>
        <ol aria-label={t('sets.hero.steps')} className="grid gap-4 sm:grid-cols-3">
          {steps.map(({ key, icon: Icon }, index) => (
            <li key={key} className="flex flex-col gap-1 border-t border-border-strong pt-3">
              <span className="flex items-center gap-2 font-display text-sm font-bold tracking-[0.06em] text-heading uppercase">
                <span aria-hidden className="text-accent tabular-nums">
                  {String(index + 1).padStart(2, '0')}
                </span>
                <Icon size={16} aria-hidden className="text-glow" />
                {t(`sets.hero.${key}`)}
              </span>
              <span className="text-sm text-muted-foreground">{t(`sets.hero.${key}Body`)}</span>
            </li>
          ))}
        </ol>
      </div>
    </section>
  )
}

/** The Sets as a table, with a radio per row to make one active. Arrow keys move between them. */
function SetTable({ sets, set }: { sets: SetsController; set: SetController }) {
  const { t } = useTranslation()
  const time = useTimeFormat()
  const group = useId()
  const { activeId } = sets.state
  // The active Set's row shows its edits before they're saved.
  const rows = sets.state.sets.map((item) =>
    item.id === set.state.id && set.state.record ? set.state.record : item,
  )

  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[30rem] border-collapse text-sm">
        <caption className="sr-only">{t('sets.list')}</caption>
        <thead>
          <tr className="border-b border-border text-left text-xs text-muted-foreground">
            <th scope="col" className="px-2 py-1.5 font-medium">
              {t('sets.column.name')}
            </th>
            <th scope="col" className="px-2 py-1.5 font-medium">
              {t('sets.column.samples')}
            </th>
            <th scope="col" className="px-2 py-1.5 font-medium">
              {t('sets.column.updated')}
            </th>
            <th scope="col" className="px-2 py-1.5 font-medium">
              {t('sets.column.applied')}
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((item) => {
            const active = item.id === activeId
            return (
              <tr
                key={item.id}
                className={cn('border-b border-border', active ? 'bg-raised' : 'bg-transparent')}
              >
                <th scope="row" className="px-2 py-1.5 text-left font-normal">
                  <label className="flex cursor-pointer items-center gap-2 rounded-xs has-focus-visible:outline-2 has-focus-visible:outline-glow">
                    <input
                      type="radio"
                      name={group}
                      aria-labelledby={`${group}-${item.id}`}
                      checked={active}
                      onChange={() => sets.actions.select(item.id)}
                      className="size-4 shrink-0 accent-accent"
                    />
                    <span
                      id={`${group}-${item.id}`}
                      className={cn('truncate', active ? 'text-heading' : 'text-foreground')}
                    >
                      {item.name}
                    </span>
                  </label>
                </th>
                <td className="px-2 py-1.5 whitespace-nowrap">
                  {t('sets.samples', { count: Object.keys(item.files).length })}
                </td>
                <td className="px-2 py-1.5 whitespace-nowrap">{time(item.updatedAt)}</td>
                <td className="px-2 py-1.5">
                  {item.applied
                    ? t('sets.appliedTo', {
                        card: item.applied.cardLabel,
                        time: time(item.applied.at),
                      })
                    : t('sets.neverApplied')}
                </td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}

/** The active Set's saved versions, newest first, each but the current one restorable. */
function Versions({ set }: { set: SetController }) {
  const { t } = useTranslation()
  const time = useTimeFormat()
  const [restored, setRestored] = useState<number | null>(null)
  const [busy, setBusy] = useState(false)
  const { versions } = set.state

  const restore = async (version: SetVersion) => {
    setBusy(true)
    setRestored(null)
    if (await set.actions.restore(version)) setRestored(version.savedAt)
    setBusy(false)
  }

  return (
    <div className="flex flex-col gap-3 text-sm">
      <p>{t('sets.versions.body')}</p>
      {restored !== null && (
        <p role="status" className="text-heading">
          {t('sets.versions.restored', { time: time(restored) })}
        </p>
      )}
      {versions.length <= 1 ? (
        <p className="text-muted-foreground">{t('sets.versions.none')}</p>
      ) : (
        <ol
          aria-label={t('sets.versions.list')}
          className="flex flex-col divide-y divide-border border border-border"
        >
          {versions.map((version, index) => (
            <li
              key={version.savedAt}
              className="flex items-center justify-between gap-2 bg-background px-3 py-1.5"
            >
              <span>
                {time(version.savedAt)}
                <span className="ml-2 text-xs text-muted-foreground">
                  {t('sets.samples', { count: Object.keys(version.files).length })}
                </span>
              </span>
              {index === 0 ? (
                <span className="text-xs text-muted-foreground">{t('sets.versions.current')}</span>
              ) : (
                <Button
                  variant="quiet"
                  icon={<Undo2 size={14} aria-hidden />}
                  aria-label={t('sets.versions.restoreLabel', { time: time(version.savedAt) })}
                  disabled={busy}
                  onClick={() => void restore(version)}
                >
                  {t('sets.versions.restore')}
                </Button>
              )}
            </li>
          ))}
        </ol>
      )}
    </div>
  )
}

export function SetsScreen({
  sets,
  set,
  card,
}: {
  sets: SetsController
  set: SetController
  card: CardController
}) {
  const { t } = useTranslation()
  const [naming, setNaming] = useState<Naming | null>(null)
  const [removing, setRemoving] = useState<SetRecord | null>(null)
  const [exporting, setExporting] = useState(false)
  const actionsId = useId()
  const { status, error } = sets.state
  const active = set.state.record

  const saveName = async (name: string) => {
    const current = naming
    setNaming(null)
    if (!current) return
    if (current.kind === 'create') await sets.actions.create(name)
    else if (current.kind === 'rename') {
      // Edits not saved yet go first, so the rename doesn't race them.
      await set.actions.flush()
      await sets.actions.rename(current.set.id, name)
    } else {
      await set.actions.flush()
      await sets.actions.duplicate(current.set.id, name)
    }
  }

  const exportZip = async (id: string) => {
    setExporting(true)
    await set.actions.flush()
    await sets.actions.exportZip(id)
    setExporting(false)
  }

  const namingTitle = !naming
    ? ''
    : naming.kind === 'create'
      ? t('sets.createTitle')
      : naming.kind === 'rename'
        ? t('sets.renameTitle', { name: naming.set.name })
        : t('sets.duplicateTitle', { name: naming.set.name })
  const namingInitial = !naming
    ? ''
    : naming.kind === 'create'
      ? t('sets.defaultName')
      : naming.kind === 'rename'
        ? naming.set.name
        : t('sets.copyName', { name: naming.set.name })

  return (
    <div className="flex flex-col gap-4">
      <SetsHero />
      {/* The Sets with the active one's problems and earlier versions on the left, the card the
          Set goes to or comes from on the right. */}
      {/* Side by side, the left column stretches to the card's height and Your Sets fills it. */}
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)]">
        <div className="flex min-w-0 flex-col gap-4">
          <Panel
            title={t('sets.list')}
            labelledBy="sets-heading"
            className="lg:flex-1"
            actions={
              <Button
                variant="primary"
                icon={<Plus size={16} aria-hidden />}
                onClick={() => setNaming({ kind: 'create' })}
              >
                {t('sets.create')}
              </Button>
            }
          >
            {error && (
              <Notice tone="error" role="alert" className="mb-4">
                <p>
                  {t(`sets.errorAction.${error.action}`)} {errorMessage(t, error.code)}
                </p>
                <Button variant="quiet" className="mt-1" onClick={sets.actions.clearError}>
                  {t('common.dismiss')}
                </Button>
              </Notice>
            )}
            {set.state.error && (
              <Notice tone="error" role="alert" className="mb-4">
                <p>
                  {t(`sets.errorAction.${set.state.error.action}`)}{' '}
                  {errorMessage(t, set.state.error.code)}
                </p>
                <Button variant="quiet" className="mt-1" onClick={set.actions.clearError}>
                  {t('common.dismiss')}
                </Button>
              </Notice>
            )}
            {status === 'loading' ? (
              <p role="status" className="text-sm text-muted-foreground">
                {t('sets.loading')}
              </p>
            ) : sets.state.sets.length === 0 ? (
              <p className="text-sm text-muted-foreground">{t('sets.empty')}</p>
            ) : (
              <>
                <SetTable sets={sets} set={set} />
                <div
                  role="group"
                  id={actionsId}
                  aria-label={t('sets.actions')}
                  className="mt-4 flex flex-wrap gap-2"
                >
                  <Button
                    icon={<Pencil size={14} aria-hidden />}
                    disabled={!active}
                    aria-describedby={active ? undefined : `${actionsId}-why`}
                    onClick={() => active && setNaming({ kind: 'rename', set: active })}
                  >
                    {t('sets.rename')}
                  </Button>
                  <Button
                    icon={<Copy size={14} aria-hidden />}
                    disabled={!active}
                    aria-describedby={active ? undefined : `${actionsId}-why`}
                    onClick={() => active && setNaming({ kind: 'duplicate', set: active })}
                  >
                    {t('sets.duplicate')}
                  </Button>
                  <Button
                    icon={exporting ? <DiscIcon turning /> : <Download size={14} aria-hidden />}
                    disabled={!active || exporting}
                    aria-describedby={active ? undefined : `${actionsId}-why`}
                    onClick={() => active && void exportZip(active.id)}
                  >
                    {exporting ? t('sets.exporting') : t('sets.export')}
                  </Button>
                  <Button
                    icon={<Trash2 size={14} aria-hidden />}
                    disabled={!active}
                    aria-describedby={active ? undefined : `${actionsId}-why`}
                    onClick={() => active && setRemoving(active)}
                  >
                    {t('sets.remove')}
                  </Button>
                  {!active && (
                    <p
                      id={`${actionsId}-why`}
                      className="self-center text-sm text-muted-foreground"
                    >
                      {t('sets.noneActive')}
                    </p>
                  )}
                </div>
              </>
            )}
          </Panel>

          {set.state.issues.length > 0 && active && set.state.status === 'ready' && (
            <Panel title={t('sets.checks.title')} labelledBy="set-checks-heading">
              <IssueList
                idBase="set-issues"
                issues={set.state.issues}
                fixFor={setFixes(set)}
                none={t('sets.checks.none')}
              />
            </Panel>
          )}
          {set.state.versions.length > 1 && active && set.state.status === 'ready' && (
            <Panel title={t('sets.versions.title')} labelledBy="set-versions-heading">
              <Versions key={active.id} set={set} />
            </Panel>
          )}
        </div>
        <div className="min-w-0 self-start">
          <CardSection card={card} set={set} />
        </div>
      </div>

      {naming && (
        <NameDialog
          title={namingTitle}
          initial={namingInitial}
          onSave={(name) => void saveName(name)}
          onCancel={() => setNaming(null)}
        />
      )}
      <ConfirmDialog
        open={removing !== null}
        title={t('sets.removeTitle', { name: removing?.name ?? '' })}
        confirmLabel={t('sets.removeConfirm')}
        closeLabel={t('common.close')}
        onCancel={() => setRemoving(null)}
        onConfirm={() => {
          const target = removing
          setRemoving(null)
          if (target) void sets.actions.remove(target.id)
        }}
      >
        {t('sets.removeBody', { name: removing?.name ?? '' })}
      </ConfirmDialog>
    </div>
  )
}
