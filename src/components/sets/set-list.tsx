/**
 * Every set as one item in a grid: the ones in this browser, then those only on the open card,
 * dashed as they can't be edited here (docs/plan/sets-build.md §2). Items are all one height: each
 * keeps a line for its standing on the card and room beside its gauges for one button, so nothing
 * moves as sets are picked, applied or edited.
 */
import { HardDriveUpload } from 'lucide-react'
import { useId, useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'

import type { CardController } from '@/hooks/use-card'
import type { SetController } from '@/hooks/use-set'
import type { SetsController } from '@/hooks/use-sets'
import { KIT_EMPTY, KIT_KEYS, SLOT_COUNT, type LoadInfo } from '@/lib/card/types'
import type { CardSet } from '@/lib/sets/card-sets'
import type { SetOnCard } from '@/lib/sets/drift'
import type { SetId, SetRecord } from '@/lib/sets/types'
import { cn } from '@/lib/utils'
import { useTimeFormat } from '@/components/card/card-backup'
import { useCardSets, type CardSetActions } from '@/components/card/card-sets'
import { IssueList, SeverityIcon, setFixes } from '@/components/card/issue-list'
import { Button } from '@/components/ui/controls'
import { SweepGauge } from '@/components/ui/disc'
import { IconButton } from '@/components/ui/icon-button'
import { InfoTip } from '@/components/ui/info-tip'
import { RowMenu, type RowMenuItem } from '@/components/ui/row-menu'
import { cardMarkInFull } from './card-mark'
import { useRelativeTime } from './relative-time'
import { SetRecordArt } from './set-record-art'

/** One count out of a fixed number, as a knob's sweep with the count in its middle. */
function Gauge({ label, value, max }: { label: string; value: number; max: number }) {
  const { t } = useTranslation()
  return (
    <div className="flex flex-col items-center gap-1">
      <dt className="order-last max-w-20 text-center text-xs text-muted-foreground">{label}</dt>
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

/** An item's button may take two lines beside the gauges in a longer language, but has one line of its own. */
function ActionLabel({ children }: { children: string }) {
  return <span className="whitespace-normal max-[22rem]:whitespace-nowrap">{children}</span>
}

/** The frame both kinds of item share, which keeps them one height. */
function Item({
  info,
  files,
  look,
  name,
  details,
  standing,
  corner,
  action,
  children,
}: {
  info: LoadInfo
  files: SetRecord['files']
  look: 'selected' | 'plain' | 'cardOnly'
  name: ReactNode
  details: ReactNode
  /** How it stands on the open card; its line is kept while there's nothing to say. */
  standing: ReactNode
  corner?: ReactNode
  /** The one button for what's likeliest next. */
  action: ReactNode
  children?: ReactNode
}) {
  const { t } = useTranslation()
  return (
    <li
      className={cn(
        'group/set grid grid-cols-[auto_minmax(0,1fr)] items-center gap-x-4 gap-y-3 rounded-sm border px-4 py-3',
        look === 'selected' && 'border-border-strong bg-raised',
        look === 'plain' && 'border-border bg-transparent',
        look === 'cardOnly' && 'border-dashed border-field-edge bg-transparent',
      )}
    >
      <SetRecordArt
        set={{ info, files }}
        active={look === 'selected'}
        className="size-20 sm:row-span-2 sm:size-32"
      />
      <div className="flex min-w-0 flex-col gap-1">
        <div className="flex h-7 items-center gap-1">
          <div className="flex min-w-0 flex-1">{name}</div>
          {corner}
        </div>
        <p className="truncate text-sm text-muted-foreground">{details}</p>
        <div className="flex h-6 items-center gap-1 text-sm text-heading">{standing}</div>
      </div>
      {/* On the narrowest screens the button's place is under the gauges, kept there too. */}
      <div className="col-span-2 flex items-center justify-between gap-3 max-[22rem]:flex-col max-[22rem]:items-stretch sm:col-span-1">
        <dl className="flex shrink-0 gap-4">
          <Gauge label={t('card.summary.slots')} value={info.slots.length} max={SLOT_COUNT} />
          <Gauge
            label={t('card.summary.keys')}
            value={info.kit.filter((value) => value !== KIT_EMPTY).length}
            max={KIT_KEYS}
          />
        </dl>
        <div className="flex justify-end max-[22rem]:h-8">{action}</div>
      </div>
      {children}
    </li>
  )
}

/** A set in this browser: its radio makes it the one being edited. */
function SetItem({
  item,
  selected,
  set,
  group,
  focusId,
  onSelect,
  card,
  standing,
  actions,
  apply,
  saveAsNew,
  menu,
}: {
  item: SetRecord
  selected: boolean
  set: SetController
  group: string
  focusId: string
  onSelect: () => void
  card: CardController
  standing: SetOnCard | undefined
  actions: CardSetActions
  apply: (() => void) | null
  saveAsNew: () => void
  menu: RowMenuItem[]
}) {
  const { t } = useTranslation()
  const time = useTimeFormat()
  const ago = useRelativeTime()
  const id = useId()
  const [open, setOpen] = useState(false)
  const { status, cardSets, viaDevice, busy } = card.state
  const where = viaDevice ? 'device' : 'card'
  const listed =
    status === 'ready' ? cardSets.sets.find((other) => other.id === item.id) : undefined

  const issues = selected && set.state.status === 'ready' ? set.state.issues : []
  const worst = (['error', 'warning', 'info'] as const).find((severity) =>
    issues.some((issue) => issue.severity === severity),
  )
  const showIssues = open && worst !== undefined

  const drift = standing?.drift
  const differs = drift === 'card' || drift === 'here' || drift === 'both'
  // Changes made on the card can be taken; ones made only here just need applying.
  const fromCard = standing?.active === true && (drift === 'card' || drift === 'both')
  const canActivate = listed !== undefined && standing?.active === false
  // Listed but not compared yet: saying nothing beats saying the wrong thing for a moment.
  const comparing = listed !== undefined && standing === undefined

  const likeliest = comparing
    ? null
    : standing?.active && drift === 'card'
      ? 'update'
      : selected && (!standing || differs || drift === 'unknown')
        ? 'apply'
        : canActivate
          ? 'activate'
          : null

  const waits = busy !== null ? t('errors.card.busy') : null
  const reason =
    likeliest === 'activate'
      ? actions.blocked
      : likeliest === 'update'
        ? waits
        : likeliest === 'apply' && !apply
          ? t('errors.card.busy')
          : null
  const locked = {
    disabled: reason !== null,
    'aria-describedby': reason === null ? undefined : `${id}-locked`,
  }
  const unlessLocked = (why: string | null) => ({
    disabled: why !== null,
    description: why ?? undefined,
  })

  return (
    <Item
      info={item.info}
      files={item.files}
      look={selected ? 'selected' : 'plain'}
      name={
        <label className="flex min-w-0 cursor-pointer items-center gap-2 rounded-xs has-focus-visible:outline-2 has-focus-visible:outline-glow">
          <input
            id={focusId}
            type="radio"
            name={group}
            aria-labelledby={`${id}-name`}
            checked={selected}
            onChange={onSelect}
            className="size-4 shrink-0 accent-accent"
          />
          <span
            id={`${id}-name`}
            className={cn('truncate text-base', selected ? 'text-heading' : 'text-foreground')}
          >
            {item.name}
          </span>
        </label>
      }
      details={
        <>
          <span>{t('sets.samples', { count: Object.keys(item.files).length })}</span>
          <span aria-hidden> · </span>
          <span>
            <span className="sr-only">{t('sets.column.updated')}: </span>
            <time dateTime={new Date(item.updatedAt).toISOString()} title={time(item.updatedAt)}>
              {ago(item.updatedAt)}
            </time>
          </span>
        </>
      }
      standing={
        standing ? (
          <>
            <span className="truncate">{cardMarkInFull(t, standing, viaDevice)}</span>
            {standing.active && differs && (
              <InfoTip hover className="shrink-0">
                {t('card.drift.summary', { name: item.name, count: standing.changes })}{' '}
                {t(`card.drift.side.${where}.${drift}`)}
              </InfoTip>
            )}
          </>
        ) : (
          status === 'ready' &&
          !comparing && (
            <span className="truncate text-muted-foreground">{t(`sets.mark.${where}.off`)}</span>
          )
        )
      }
      corner={
        <>
          {worst && (
            <IconButton
              variant="quiet"
              className="px-1.5"
              label={t('card.issues.found', { count: issues.length })}
              icon={<SeverityIcon severity={worst} />}
              aria-expanded={showIssues}
              aria-controls={showIssues ? `${id}-checks` : undefined}
              onClick={() => setOpen(!open)}
            />
          )}
          <RowMenu
            label={t('sets.actions', { name: item.name })}
            items={[
              ...(selected && apply
                ? [
                    {
                      label:
                        standing?.active && drift === 'card'
                          ? t(`card.drift.revert.${where}`)
                          : t('card.apply.button'),
                      onSelect: apply,
                    },
                  ]
                : []),
              // Beside Apply, for a set whose copy on the card is the one wanted.
              ...(canActivate && likeliest !== 'activate'
                ? [
                    {
                      label: t('card.sets.makeActive'),
                      onSelect: () => actions.makeActive(listed),
                      ...unlessLocked(actions.blocked),
                    },
                  ]
                : []),
              ...(fromCard
                ? [
                    {
                      label: t('card.drift.update'),
                      onSelect: () => actions.update(item),
                      ...unlessLocked(waits),
                    },
                    {
                      label: t('card.drift.saveAsNew'),
                      onSelect: saveAsNew,
                      ...unlessLocked(waits),
                    },
                  ]
                : []),
              ...menu,
            ]}
          />
        </>
      }
      action={
        <>
          {likeliest === 'apply' && (
            <Button
              variant="primary"
              icon={<HardDriveUpload size={16} aria-hidden className="max-sm:hidden" />}
              onClick={() => apply?.()}
              {...locked}
            >
              <ActionLabel>{t('card.apply.button')}</ActionLabel>
            </Button>
          )}
          {likeliest === 'update' && (
            <Button onClick={() => actions.update(item)} {...locked}>
              <ActionLabel>{t('card.drift.update')}</ActionLabel>
            </Button>
          )}
          {likeliest === 'activate' && (
            <Button
              aria-label={t('card.sets.makeActiveLabel', { name: item.name })}
              onClick={() => listed && actions.makeActive(listed)}
              {...locked}
            >
              <ActionLabel>{t('card.sets.makeActive')}</ActionLabel>
            </Button>
          )}
          {reason !== null && (
            <span id={`${id}-locked`} className="sr-only">
              {reason}
            </span>
          )}
        </>
      }
    >
      {showIssues && (
        <section
          id={`${id}-checks`}
          aria-label={t('sets.checks.title')}
          className="col-span-2 min-w-0"
        >
          <IssueList
            idBase="set-issues"
            issues={issues}
            fixFor={setFixes(set)}
            none={t('sets.checks.none')}
          />
        </section>
      )}
    </Item>
  )
}

/** A set on the card that this browser doesn't have. */
function CardOnlyItem({
  item,
  focusId,
  card,
  actions,
}: {
  item: CardSet
  focusId: string
  card: CardController
  actions: CardSetActions
}) {
  const { t } = useTranslation()
  const id = useId()
  const { activeSet, viaDevice } = card.state
  const where = viaDevice ? 'device' : 'card'
  const active = item.id === activeSet.id
  return (
    <Item
      info={item.info}
      // Its samples aren't in the Library, so its record's grooves are even.
      files={{}}
      look="cardOnly"
      name={
        // Takes the focus of its button, which goes once the set is active.
        <span id={focusId} tabIndex={-1} className="truncate text-base text-foreground">
          {item.name}
        </span>
      }
      details={t('sets.samples', {
        count: new Set(item.info.slots.map((slot) => slot.file.toLowerCase())).size,
      })}
      standing={
        <span className="truncate">
          {active && activeSet.changed
            ? t('card.sets.activeChanged')
            : t(`sets.mark.${where}.${active ? 'onlyActive' : 'only'}`)}
        </span>
      }
      action={
        !active && (
          <>
            <Button
              aria-label={t('card.sets.makeActiveLabel', { name: item.name })}
              aria-describedby={actions.blocked ? `${id}-locked` : undefined}
              disabled={actions.blocked !== null}
              onClick={() => actions.makeActive(item)}
            >
              <ActionLabel>{t('card.sets.makeActive')}</ActionLabel>
            </Button>
            {actions.blocked && (
              <span id={`${id}-locked`} className="sr-only">
                {actions.blocked}
              </span>
            )}
          </>
        )
      }
    />
  )
}

/** The radios are one tab stop that picks the set being edited with the arrow keys. */
export function SetList({
  sets,
  set,
  card,
  standings,
  apply,
  updateSet,
  saveAsNew,
  menuFor,
}: {
  sets: SetsController
  set: SetController
  card: CardController
  /** Each Set's standing on the open card. */
  standings: ReadonlyMap<SetId, SetOnCard>
  /** Applies the selected set to a card; null while the card is busy. */
  apply: (() => void) | null
  /** Replaces a Set with what the open card plays. */
  updateSet: (id: SetId) => Promise<boolean>
  /** Keeps what the open card plays as another Set. */
  saveAsNew: () => void
  menuFor: (item: SetRecord, selected: boolean) => RowMenuItem[]
}) {
  const { t } = useTranslation()
  const group = useId()
  const focusId = (id: string) => `${group}-${id}`
  const actions = useCardSets(card, {
    updateSet,
    focusSet: (id) => document.getElementById(focusId(id))?.focus(),
  })
  const { sets: saved, activeId } = sets.state
  // The selected set shows its edits before they're saved.
  const items = saved.map((item) =>
    item.id === set.state.id && set.state.record ? set.state.record : item,
  )
  const cardOnly =
    card.state.status === 'ready'
      ? card.state.cardSets.sets.filter(({ id }) => !saved.some((item) => item.id === id))
      : []

  return (
    <>
      {actions.ui}
      {items.length === 0 && <p className="text-sm text-muted-foreground">{t('sets.empty')}</p>}
      {items.length + cardOnly.length > 0 && (
        <ul
          aria-label={t('sets.list')}
          className={cn('grid items-start gap-3 lg:grid-cols-2', items.length === 0 && 'mt-3')}
        >
          {items.map((item) => (
            <SetItem
              key={item.id}
              item={item}
              selected={item.id === activeId}
              set={set}
              group={group}
              focusId={focusId(item.id)}
              onSelect={() => sets.actions.select(item.id)}
              card={card}
              standing={standings.get(item.id)}
              actions={actions}
              apply={apply}
              saveAsNew={saveAsNew}
              menu={menuFor(item, item.id === activeId)}
            />
          ))}
          {cardOnly.map((item) => (
            <CardOnlyItem
              key={item.id}
              item={item}
              focusId={focusId(item.id)}
              card={card}
              actions={actions}
            />
          ))}
        </ul>
      )}
    </>
  )
}
