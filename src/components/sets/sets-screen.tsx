/**
 * Home (docs/plan/sets-build.md §2): a welcome, then every set as one item with its size, how full
 * it is and a menu to apply it to a card, rename, copy, export or delete it; New set from card brings a
 * card in as a new set and New set from zip a shared or exported one, both in New set's menu (docs/plan/set-zip-import.md);
 * the active set's menu also opens its saved versions, and its item its problems. Below, one panel
 * for the open card, when there is one.
 */
import { ChevronDown, HardDriveUpload, Monitor, Plus, SlidersHorizontal } from 'lucide-react'
import { useId, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'

import type { CardController } from '@/hooks/use-card'
import type { SetController } from '@/hooks/use-set'
import type { ImportedZip, SetsController } from '@/hooks/use-sets'
import { KIT_EMPTY, KIT_KEYS, SLOT_COUNT } from '@/lib/card/types'
import type { SetOnCard } from '@/lib/sets/drift'
import type { SetId, SetRecord } from '@/lib/sets/types'
import { useDevice } from '@/lib/device/device-provider'
import { cn } from '@/lib/utils'
import { useTimeFormat } from '@/components/card/card-backup'
import { CardPanel } from '@/components/card/card-section'
import { SdCardArt } from '@/components/card/sd-card-art'
import { useSetOnCard } from '@/components/card/set-on-card'
import { IssueList, SeverityIcon, setFixes } from '@/components/card/issue-list'
import { errorMessage } from '@/components/messages'
import { ModeSignpost } from '@/components/ui/mode-signpost'
import { ConfirmDialog } from '@/components/ui/confirm-dialog'
import { Button, Panel } from '@/components/ui/controls'
import { Toast } from '@/components/ui/toast'
import { DiscIcon, SweepGauge } from '@/components/ui/disc'
import { RowMenu, type RowMenuItem } from '@/components/ui/row-menu'
import { Md7Wireframe } from '@/components/shell/md7-wireframe'
import { cardMark } from './card-mark'
import { ImportCardDialog } from './import-card-dialog'
import { NameDialog } from './name-dialog'
import { VersionsDialog } from './versions-dialog'
import { useRelativeTime } from './relative-time'

/** Files a zip's manifest uses that couldn't be added; its other issues are about the manifest. */
const skippedFiles = (imported: ImportedZip) =>
  imported.issues.filter((issue) => !issue.code.startsWith('manifest.')).length

type Naming =
  { kind: 'create' } | { kind: 'rename'; set: SetRecord } | { kind: 'duplicate'; set: SetRecord }

/**
 * The screen's first panel: the MD-7 drawing on a platter's grooves, which is decoration, beside
 * three steps: learn the MD-7 in the "MD-7 Screen" window, build a Set, apply it to a card.
 */
function SetsHero({ onOpenGuide }: { onOpenGuide: () => void }) {
  const { t } = useTranslation()
  const steps = [
    { key: 'learn', icon: Monitor },
    { key: 'build', icon: SlidersHorizontal },
    { key: 'apply', icon: HardDriveUpload },
  ] as const
  return (
    <section
      aria-labelledby="sets-title"
      className="grid overflow-hidden rounded-sm border border-border bg-surface md:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)]"
    >
      {/* The drawing has the whole panel; only the text keeps padding. */}
      <div
        aria-hidden
        className="relative h-56 min-w-0 overflow-hidden sm:h-72 md:h-auto md:min-h-72"
      >
        <span className="absolute top-1/2 left-1/2 size-[34rem] -translate-x-1/2 -translate-y-1/2 chrome-grooves motion-safe:animate-groove-pulse" />
        {/* The size of its panel: the camera keeps the whole model in view however it is turned. */}
        <Md7Wireframe weight={1.6} className="absolute inset-0 size-full" />
      </div>
      <div className="flex min-w-0 flex-col justify-center gap-5 p-6">
        <div>
          <h2 id="sets-title" className="font-display text-2xl font-bold text-heading sm:text-3xl">
            {t('sets.hero.welcome')}
          </h2>
          <p className="mt-2 max-w-prose text-base text-heading">{t('sets.hero.lead')}</p>
          <ModeSignpost data="set" className="mt-2 max-w-prose" />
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
              {key === 'learn' && (
                <Button size="sm" className="mt-2 self-start" onClick={onOpenGuide}>
                  {t('sets.hero.openScreen')}
                </Button>
              )}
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
      {/* The arc's open foot leaves the box's last 9px empty: the negative margin brings the label up to it. */}
      <dd className="relative -mb-2 grid size-14 place-items-center text-center">
        <SweepGauge
          value={value / max}
          size={56}
          className="absolute inset-0 text-accent motion-safe:animate-enter"
        />
        <span className="leading-none">
          <span className="font-display text-lg font-bold text-heading">{value}</span>
          <span aria-hidden className="text-[10px] text-muted-foreground">
            {t('card.summary.fraction', { max })}
          </span>{' '}
          <span className="sr-only">{t('card.summary.of', { max })}</span>
        </span>
      </dd>
    </div>
  )
}

/**
 * The foot of the active set's item: its problems, when it has any, behind a button that says how
 * many, and Apply to card.
 */
function ActiveSetFooter({ set, apply }: { set: SetController; apply: (() => void) | null }) {
  const { t } = useTranslation()
  const id = useId()
  const [open, setOpen] = useState(false)
  const issues = set.state.status === 'ready' ? set.state.issues : []
  const worst = (['error', 'warning', 'info'] as const).find((severity) =>
    issues.some((issue) => issue.severity === severity),
  )
  return (
    <>
      <div className="flex w-full flex-wrap items-center justify-end gap-2">
        {worst && (
          <Button
            icon={<SeverityIcon severity={worst} />}
            className="mr-auto"
            aria-expanded={open}
            aria-controls={open ? `${id}-checks` : undefined}
            onClick={() => setOpen(!open)}
          >
            {t('card.issues.found', { count: issues.length })}
            <ChevronDown size={16} aria-hidden className={cn(open && 'rotate-180')} />
          </Button>
        )}
        <Button
          variant="primary"
          icon={<HardDriveUpload size={16} aria-hidden />}
          disabled={!apply}
          aria-describedby={apply ? undefined : `${id}-busy`}
          onClick={() => apply?.()}
        >
          {t('card.apply.button')}
        </Button>
        {!apply && (
          <span id={`${id}-busy`} className="sr-only">
            {t('errors.card.busy')}
          </span>
        )}
      </div>
      {open && issues.length > 0 && (
        <section id={`${id}-checks`} aria-label={t('sets.checks.title')} className="w-full">
          <IssueList
            idBase="set-issues"
            issues={issues}
            fixFor={setFixes(set)}
            none={t('sets.checks.none')}
          />
        </section>
      )}
    </>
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
  apply,
  card,
  standings,
}: {
  sets: SetsController
  set: SetController
  card: CardController
  standings: ReadonlyMap<SetId, SetOnCard>
  /** Applies the active set to a card; null while the card is busy. */
  apply: (() => void) | null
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
    <ul aria-label={t('sets.list')} className="grid items-start gap-3 lg:grid-cols-2">
      {items.map((item) => {
        const active = item.id === activeId
        const keys = item.info.kit.filter((value) => value !== KIT_EMPTY).length
        const standing = standings.get(item.id)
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
                {standing && (
                  <>
                    <span aria-hidden>·</span>
                    <span className="text-heading">
                      {cardMark(t, standing, card.state.viaDevice)}
                    </span>
                  </>
                )}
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
            {active && <ActiveSetFooter set={set} apply={apply} />}
          </li>
        )
      })}
    </ul>
  )
}

export function SetsScreen({
  sets,
  set,
  card,
  standings,
  onOpenGuide,
}: {
  sets: SetsController
  set: SetController
  card: CardController
  /** Each Set's standing on the open card. */
  standings: ReadonlyMap<SetId, SetOnCard>
  /** Opens the "MD-7 Screen" window. */
  onOpenGuide: () => void
}) {
  const { t } = useTranslation()
  const [naming, setNaming] = useState<Naming | null>(null)
  const [removing, setRemoving] = useState<SetRecord | null>(null)
  const [exporting, setExporting] = useState(false)
  const [viewingVersions, setViewingVersions] = useState(false)
  const [askingImport, setAskingImport] = useState(false)
  const zipInput = useRef<HTMLInputElement>(null)
  const [importingZip, setImportingZip] = useState(false)
  const [importedZip, setImportedZip] = useState<ImportedZip | null>(null)
  const { status, error } = sets.state
  const active = set.state.record
  const onCard = useSetOnCard(card, set)
  const device = useDevice()
  const playing = sets.state.sets.find((item) => standings.get(item.id)?.active) ?? null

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

  const importZip = async (file: File) => {
    setImportedZip(null)
    setImportingZip(true)
    // Edits not saved yet go first, since the new Set becomes active.
    await set.actions.flush()
    const imported = await sets.actions.importZip(file, t('sets.defaultName'))
    setImportingZip(false)
    if (imported) setImportedZip(imported)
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
      <SetsHero onOpenGuide={onOpenGuide} />
      <Panel
        title={t('sets.list')}
        labelledBy="sets-heading"
        actions={
          // A split button: New set, and an attached arrow with the other ways to make one and the ways to
          // open a card.
          <div className="inline-flex items-stretch">
            <Button
              variant="primary"
              icon={<Plus size={16} aria-hidden />}
              className="relative rounded-r-none focus-visible:z-10"
              onClick={() => setNaming({ kind: 'create' })}
            >
              {t('sets.create')}
            </Button>
            <span aria-hidden className="w-px bg-on-accent/50" />
            <RowMenu
              label={t('sets.newMenu')}
              variant="primary"
              icon={<ChevronDown size={16} aria-hidden />}
              className="relative rounded-l-none px-1.5 focus-visible:z-10"
              items={[
                {
                  label: t('sets.importCard'),
                  onSelect: () => setAskingImport(true),
                  disabled: !onCard.importCard || !device.cardSupport.picker,
                  description: !device.cardSupport.picker
                    ? t('unsupported.title')
                    : !onCard.importCard
                      ? t('errors.card.busy')
                      : undefined,
                },
                {
                  label: t('sets.importZip.button'),
                  onSelect: () => zipInput.current?.click(),
                  disabled: importingZip,
                  description: importingZip ? t('sets.importZip.busy') : undefined,
                },
                // Opening a card shows its sets; it makes none here.
                {
                  label: t('card.sets.open'),
                  onSelect: () => void card.actions.open(),
                  disabled: !onCard.importCard || !device.cardSupport.picker,
                  description: !device.cardSupport.picker
                    ? t('unsupported.title')
                    : !onCard.importCard
                      ? t('errors.card.busy')
                      : undefined,
                },
                {
                  label: t('card.usb.connect'),
                  onSelect: () => void card.actions.openDevice(),
                  disabled: !onCard.importCard,
                  description: onCard.importCard ? undefined : t('errors.card.busy'),
                },
              ]}
            />
            <input
              ref={zipInput}
              type="file"
              accept=".zip,application/zip"
              aria-label={t('sets.importZip.input')}
              tabIndex={-1}
              hidden
              onChange={(event) => {
                const file = event.target.files?.[0]
                event.target.value = ''
                if (file) void importZip(file)
              }}
            />
          </div>
        }
      >
        {/* Toasts: they float over the page rather than sit in it. */}
        {error && (
          <Toast tone="error" onDismiss={sets.actions.clearError}>
            {t(`sets.errorAction.${error.action}`)} {errorMessage(t, error.code)}
          </Toast>
        )}
        {set.state.error && (
          <Toast tone="error" onDismiss={set.actions.clearError}>
            {t(`sets.errorAction.${set.state.error.action}`)}{' '}
            {errorMessage(t, set.state.error.code)}
          </Toast>
        )}
        {onCard.status}
        {exporting && <Toast icon={<DiscIcon turning />}>{t('sets.exporting')}</Toast>}
        {importingZip && <Toast icon={<DiscIcon turning />}>{t('sets.importZip.importing')}</Toast>}
        {importedZip && (
          <Toast onDismiss={() => setImportedZip(null)} autoDismiss>
            {t('sets.importZip.done', { name: importedZip.name })}
            {skippedFiles(importedZip) > 0 &&
              ` ${t('card.importSet.skipped', { count: skippedFiles(importedZip) })}`}
          </Toast>
        )}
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
            apply={onCard.apply}
            card={card}
            standings={standings}
            menuFor={(item, isActive) => [
              ...(isActive && onCard.apply
                ? [{ label: t('card.apply.button'), onSelect: onCard.apply }]
                : []),
              ...(isActive && set.state.status === 'ready'
                ? [{ label: t('sets.versions.open'), onSelect: () => setViewingVersions(true) }]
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
      </Panel>

      <CardPanel
        card={card}
        onDevice={{
          standings,
          playing,
          // Applying writes the selected Set, so only offered when that is the one playing.
          send: playing?.id === sets.state.activeId ? onCard.apply : null,
          update: () => (playing ? onCard.updateSet(playing.id) : Promise.resolve(false)),
          saveAsNew: onCard.saveAsNew,
        }}
      />

      {onCard.dialog}
      {askingImport && (
        <ImportCardDialog
          onChoose={() => {
            setAskingImport(false)
            onCard.importCard?.()
          }}
          onClose={() => setAskingImport(false)}
        />
      )}
      {viewingVersions && active && (
        <VersionsDialog name={active.name} set={set} onClose={() => setViewingVersions(false)} />
      )}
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
