/**
 * Home (docs/plan/sets-build.md §2): a welcome, then every set as one item with its size, how full
 * it is and a menu to apply it to a card, rename, copy, export or delete it; Import card brings a
 * card in as a new set. Below, the active set's problems and versions and the open card's, when
 * there are any.
 */
import { FolderInput, HardDriveUpload, Import, Plus, SlidersHorizontal, Undo2 } from 'lucide-react'
import { useId, useState } from 'react'
import { useTranslation } from 'react-i18next'

import type { CardController } from '@/hooks/use-card'
import type { SetController } from '@/hooks/use-set'
import type { SetsController } from '@/hooks/use-sets'
import { KIT_EMPTY, KIT_KEYS, SLOT_COUNT } from '@/lib/card/types'
import type { SetRecord, SetVersion } from '@/lib/sets/types'
import { useDevice } from '@/lib/device/device-provider'
import { cn } from '@/lib/utils'
import { useTimeFormat } from '@/components/card/card-backup'
import { CardExtras } from '@/components/card/card-section'
import { SdCardArt } from '@/components/card/sd-card-art'
import { useSetOnCard } from '@/components/card/set-on-card'
import { IssueList, setFixes } from '@/components/card/issue-list'
import { errorMessage } from '@/components/messages'
import { ConfirmDialog } from '@/components/ui/confirm-dialog'
import { Button, Notice, Panel } from '@/components/ui/controls'
import { DiscIcon, SweepGauge } from '@/components/ui/disc'
import { RowMenu, type RowMenuItem } from '@/components/ui/row-menu'
import { Md7Wireframe } from '@/components/shell/md7-wireframe'
import { NameDialog } from './name-dialog'
import { useRelativeTime } from './relative-time'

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
      className="grid overflow-hidden rounded-sm border border-border bg-surface md:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)]"
    >
      {/* The drawing runs to the panel's edges; only the text keeps padding. */}
      <div
        aria-hidden
        className="relative h-56 min-w-0 overflow-hidden sm:h-72 md:h-auto md:min-h-72"
      >
        <span className="absolute top-1/2 left-1/2 size-[34rem] -translate-x-1/2 -translate-y-1/2 chrome-grooves motion-safe:animate-groove-pulse" />
        {/* Larger than its column, so the model fills it; the far ends of its sway are clipped. */}
        <Md7Wireframe
          weight={1.6}
          className="absolute -top-12 -left-10 h-[calc(100%+6rem)] w-[calc(100%+5rem)]"
        />
      </div>
      <div className="flex min-w-0 flex-col justify-center gap-5 p-6">
        <div>
          <h2 id="sets-title" className="font-display text-2xl font-bold text-heading sm:text-3xl">
            {t('sets.hero.welcome')}
          </h2>
          <p className="mt-2 max-w-prose text-base text-heading">{t('sets.hero.lead')}</p>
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

/** One count out of a fixed number, as a knob's sweep with the count in its middle. */
function Gauge({ label, value, max }: { label: string; value: number; max: number }) {
  const { t } = useTranslation()
  return (
    <div className="flex flex-col items-center gap-1">
      <dt className="order-last text-xs text-muted-foreground">{label}</dt>
      <dd className="relative grid size-14 place-items-center text-center">
        <SweepGauge
          value={value / max}
          size={56}
          className="absolute inset-0 text-accent motion-safe:animate-enter"
        />
        <span className="flex flex-col leading-none">
          <span className="font-display text-lg font-bold text-heading">{value}</span>
          <span className="text-[10px] text-muted-foreground">{t('card.summary.of', { max })}</span>
        </span>
      </dd>
    </div>
  )
}

/**
 * Every set as one item: its SD card outline, name, size and last update, how full its slots and
 * kit are, and a menu. The radios are one tab stop that makes a set active with the arrow keys.
 */
function SetList({
  sets,
  set,
  menuFor,
}: {
  sets: SetsController
  set: SetController
  menuFor: (item: SetRecord, active: boolean) => RowMenuItem[]
}) {
  const { t } = useTranslation()
  const time = useTimeFormat()
  const ago = useRelativeTime()
  const group = useId()
  const { activeId } = sets.state
  // The active set shows its edits before they're saved.
  const items = sets.state.sets.map((item) =>
    item.id === set.state.id && set.state.record ? set.state.record : item,
  )

  return (
    <ul aria-label={t('sets.list')} className="grid gap-3 lg:grid-cols-2">
      {items.map((item) => {
        const active = item.id === activeId
        const keys = item.info.kit.filter((value) => value !== KIT_EMPTY).length
        return (
          <li
            key={item.id}
            className={cn(
              'flex flex-wrap items-center gap-x-5 gap-y-3 rounded-sm border px-4 py-3',
              active ? 'border-border-strong bg-raised' : 'border-border bg-transparent',
            )}
          >
            <SdCardArt
              className={cn('h-14 w-11', active ? 'text-accent' : 'text-muted-foreground')}
            />
            <div className="flex min-w-40 flex-1 flex-col gap-1">
              <label className="flex cursor-pointer items-center gap-2 self-start rounded-xs has-focus-visible:outline-2 has-focus-visible:outline-glow">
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
                  className={cn('truncate text-base', active ? 'text-heading' : 'text-foreground')}
                >
                  {item.name}
                </span>
              </label>
              <p className="flex flex-wrap gap-x-2 text-sm text-muted-foreground">
                <span>{t('sets.samples', { count: Object.keys(item.files).length })}</span>
                <span aria-hidden>·</span>
                <span>
                  <span className="sr-only">{t('sets.column.updated')}: </span>
                  <time
                    dateTime={new Date(item.updatedAt).toISOString()}
                    title={time(item.updatedAt)}
                  >
                    {ago(item.updatedAt)}
                  </time>
                </span>
              </p>
            </div>
            <dl className="flex gap-4">
              <Gauge
                label={t('card.summary.slots')}
                value={item.info.slots.length}
                max={SLOT_COUNT}
              />
              <Gauge label={t('card.summary.keys')} value={keys} max={KIT_KEYS} />
            </dl>
            <RowMenu label={t('sets.actions', { name: item.name })} items={menuFor(item, active)} />
          </li>
        )
      })}
    </ul>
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
  const { status, error } = sets.state
  const active = set.state.record
  const onCard = useSetOnCard(card, set)
  const device = useDevice()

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
      <Panel
        title={t('sets.list')}
        labelledBy="sets-heading"
        actions={
          <>
            <Button
              icon={<FolderInput size={16} aria-hidden />}
              disabled={!onCard.importCard || !device.cardSupport.picker}
              aria-describedby={device.cardSupport.picker ? undefined : 'card-unsupported'}
              onClick={() => onCard.importCard?.()}
            >
              {t('sets.importCard')}
            </Button>
            <Button
              variant="primary"
              icon={<Plus size={16} aria-hidden />}
              onClick={() => setNaming({ kind: 'create' })}
            >
              {t('sets.create')}
            </Button>
          </>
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
        <div className="mb-4 flex flex-col gap-2 empty:hidden">{onCard.status}</div>
        {status === 'loading' ? (
          <p role="status" className="text-sm text-muted-foreground">
            {t('sets.loading')}
          </p>
        ) : sets.state.sets.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t('sets.empty')}</p>
        ) : (
          <SetList
            sets={sets}
            set={set}
            menuFor={(item, isActive) => [
              ...(isActive && onCard.apply
                ? [{ label: t('card.apply.button'), onSelect: onCard.apply }]
                : []),
              { label: t('sets.rename'), onSelect: () => setNaming({ kind: 'rename', set: item }) },
              {
                label: t('sets.duplicate'),
                onSelect: () => setNaming({ kind: 'duplicate', set: item }),
              },
              ...(exporting
                ? []
                : [{ label: t('sets.export'), onSelect: () => void exportZip(item.id) }]),
              { label: t('sets.remove'), onSelect: () => setRemoving(item), danger: true },
            ]}
          />
        )}
        {exporting && (
          <p role="status" className="mt-4 flex items-center gap-2 text-sm text-heading">
            <DiscIcon turning />
            {t('sets.exporting')}
          </p>
        )}
      </Panel>

      {/* What only some Sets and cards need, side by side when both have something. */}
      <div className="grid items-start gap-4 empty:hidden lg:grid-cols-2">
        <CardExtras card={card} />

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

      {onCard.dialog}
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
