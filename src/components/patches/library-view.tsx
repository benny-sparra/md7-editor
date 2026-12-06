/**
 * The Patches screen's DX7 libraries view (docs/plan/sound-library.md): other people's DX7 voices,
 * found by name, collection, bank and MD-7 fit. The voices are one listbox, a single tab stop moved with
 * the arrow keys; the chosen voice opens beside it with its fit, favourite, `.syx` export and the
 * read-only DX7 panel. Credits for each collection close the view.
 */
import { Download, ExternalLink, Send, Star } from 'lucide-react'
import { useEffect, useId, type KeyboardEvent } from 'react'
import { useTranslation } from 'react-i18next'

import {
  usePatchLibrary,
  type PatchLibraryExport,
  type PatchLibraryOpenVoice,
  type PatchLibraryRow,
  type PatchLibraryState,
} from '@/hooks/use-patch-library'
import { useDevice } from '@/lib/device/device-provider'
import type { LibraryVoiceId } from '@/lib/patches/library/types'
import { cn } from '@/lib/utils'
import { tKey } from '@/components/messages'
import { Badge, Button, Notice, inputClass, labelClass } from '@/components/ui/controls'
import { Switch } from '@/components/ui/switch'
import { Toast, useDismissable } from '@/components/ui/toast'
import { Dx7Panel } from './dx7-panel'
import { PanelGroup } from './panel-group'

const KEY = 'patches.library'
/** How far Page Up and Page Down move through the voices. */
const PAGE = 10

/** The voices, as one listbox: choosing a voice (by click or arrow key) opens it. */
function VoiceList({
  rows,
  openId,
  onOpen,
}: {
  rows: readonly PatchLibraryRow[]
  openId: LibraryVoiceId | null
  onOpen: (id: LibraryVoiceId) => void
}) {
  const { t } = useTranslation()
  const listId = useId()
  const optionId = (id: string) => `${listId}-${id}`
  const at = rows.findIndex((row) => row.entry.id === openId)

  // Keeps the chosen voice in sight as the arrow keys move through the list.
  useEffect(() => {
    if (openId)
      document.getElementById(`${listId}-${openId}`)?.scrollIntoView?.({ block: 'nearest' })
  }, [listId, openId])

  const onKeyDown = (event: KeyboardEvent) => {
    const last = rows.length - 1
    const from = Math.max(at, 0)
    const to = {
      ArrowDown: at < 0 ? 0 : Math.min(at + 1, last),
      ArrowUp: Math.max(at - 1, 0),
      PageDown: Math.min(from + PAGE, last),
      PageUp: Math.max(from - PAGE, 0),
      Home: 0,
      End: last,
    }[event.key]
    if (to === undefined) return
    event.preventDefault()
    onOpen(rows[to].entry.id)
  }

  return (
    <div
      role="listbox"
      tabIndex={0}
      aria-label={t(`${KEY}.list`)}
      aria-activedescendant={at < 0 ? undefined : optionId(rows[at].entry.id)}
      onKeyDown={onKeyDown}
      className="flex max-h-80 flex-col gap-px overflow-y-auto rounded-sm border border-border bg-background p-1 md:max-h-[36rem]"
    >
      {rows.map(({ entry, bank, favourite }) => {
        const id = optionId(entry.id)
        const selected = entry.id === openId
        const summary =
          entry.fit.length === 0
            ? t(`${KEY}.summary.asWritten`)
            : t(`${KEY}.summary.ignored`, { count: entry.fit.length })
        return (
          // Focus stays on the listbox, which takes the keys for its options and points at the
          // chosen one with aria-activedescendant.
          // oxlint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/interactive-supports-focus
          <div
            key={entry.id}
            id={id}
            role="option"
            aria-selected={selected}
            aria-labelledby={`${id}-name`}
            aria-describedby={`${id}-about`}
            onClick={() => onOpen(entry.id)}
            className={cn(
              'cursor-pointer rounded-xs border px-2 py-1 transition-colors',
              selected ? 'border-accent bg-raised' : 'border-transparent hover:bg-surface',
            )}
          >
            <span className="flex items-baseline justify-between gap-2">
              <span id={`${id}-name`} className="truncate font-mono text-sm text-heading">
                {entry.name}
              </span>
              <span
                aria-hidden
                className={cn(
                  'shrink-0 text-xs',
                  entry.fit.length === 0 ? 'text-glow' : 'text-muted-foreground',
                )}
              >
                {summary}
              </span>
            </span>
            <span aria-hidden className="flex items-center gap-1 text-xs text-muted-foreground">
              <span className="truncate">{bank.name}</span>
              {favourite && <Star size={12} className="shrink-0 fill-glow text-glow" />}
            </span>
            <span id={`${id}-about`} hidden>
              {[bank.name, summary, ...(favourite ? [t(`${KEY}.favourite`)] : [])].join(', ')}
            </span>
          </div>
        )
      })}
    </div>
  )
}

/** Which of the settings the MD-7 ignores a voice uses, by name. */
function Fit({ fit }: { fit: PatchLibraryOpenVoice['entry']['fit'] }) {
  const { t } = useTranslation()
  return (
    <PanelGroup title={t(`${KEY}.fit.title`)}>
      {fit.length === 0 ? (
        <p className="text-sm text-glow">{t(`${KEY}.fit.asWritten`)}</p>
      ) : (
        <>
          <p className="text-sm text-foreground">{t(`${KEY}.fit.ignored`)}</p>
          <ul className="flex flex-wrap gap-1">
            {fit.map((code) => (
              <li key={code}>
                <Badge tone="warning">{t(`${KEY}.fit.code.${code}`)}</Badge>
              </li>
            ))}
          </ul>
        </>
      )}
    </PanelGroup>
  )
}

/** The open voice: its place, favourite, exports, the disabled Send, its fit and its settings. */
function OpenVoice({
  open,
  favourite,
  onFavourite,
  onExportVoice,
  onExportBank,
}: {
  open: PatchLibraryOpenVoice
  favourite: boolean
  onFavourite: () => void
  onExportVoice: () => void
  onExportBank: () => void
}) {
  const { t } = useTranslation()
  const headingId = useId()
  const blockedId = useId()
  const sendId = useId()
  const { entry, bank, group } = open
  const blocked = open.status === 'ready' && open.voiceExportBlocked !== null
  return (
    <section aria-labelledby={headingId} className="flex min-w-0 flex-col gap-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <h3 id={headingId} className="truncate font-mono text-lg text-heading">
            {entry.name}
          </h3>
          <p className="text-xs text-muted-foreground">
            {t(`${KEY}.place`, { number: entry.slot + 1, bank: bank.name, group: group.name })}
          </p>
        </div>
        <Button
          variant="quiet"
          className="px-1.5"
          aria-pressed={favourite}
          aria-label={t('patches.favourite', { name: entry.name })}
          icon={
            <Star
              size={18}
              aria-hidden
              className={favourite ? 'fill-glow text-glow' : 'text-muted-foreground'}
            />
          }
          onClick={onFavourite}
        />
      </div>
      <div role="group" aria-label={t(`${KEY}.actions`)} className="flex flex-wrap gap-2">
        <Button
          icon={<Download size={16} aria-hidden />}
          disabled={blocked}
          aria-describedby={blocked ? blockedId : undefined}
          onClick={onExportVoice}
        >
          {t(`${KEY}.exportVoice`)}
        </Button>
        <Button icon={<Download size={16} aria-hidden />} onClick={onExportBank}>
          {t(`${KEY}.exportBank`)}
        </Button>
        <Button icon={<Send size={16} aria-hidden />} disabled aria-describedby={sendId}>
          {t(`${KEY}.send`)}
        </Button>
      </div>
      <div className="flex flex-col gap-1 text-xs text-muted-foreground">
        {blocked && <p id={blockedId}>{t(`${KEY}.exportVoiceBlocked`)}</p>}
        <p id={sendId}>{t(`${KEY}.sendBlocked`)}</p>
      </div>
      <Fit fit={entry.fit} />
      {open.status === 'loading' && (
        <p role="status" className="text-sm text-muted-foreground">
          {t(`${KEY}.loadingBank`, { bank: bank.name })}
        </p>
      )}
      {open.status === 'error' && <Notice tone="error">{tKey(t, `errors.${open.code}`)}</Notice>}
      {open.status === 'ready' && <Dx7Panel voice={open.voice} name={entry.name} />}
    </section>
  )
}

/** Each collection's name, linked to its source, with its licence. */
function Credits({ groups, banks }: Pick<PatchLibraryState, 'groups' | 'banks'>) {
  const { t } = useTranslation()
  const headingId = useId()
  return (
    <section
      aria-labelledby={headingId}
      className="flex flex-col gap-2 border-t border-border pt-4"
    >
      <h3
        id={headingId}
        className="font-display text-[10px] tracking-[0.14em] text-muted-foreground uppercase"
      >
        {t(`${KEY}.credits.title`)}
      </h3>
      <p className="text-sm text-muted-foreground">{t(`${KEY}.credits.intro`)}</p>
      <ul className="flex flex-col gap-1 text-sm">
        {groups.map((group) => (
          <li key={group.id} className="flex flex-wrap items-baseline gap-x-2">
            <a
              href={group.sourceUrl}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 text-heading underline underline-offset-2"
            >
              {group.name}
              <ExternalLink size={12} aria-hidden />
              <span className="sr-only">{t('common.newTab')}</span>
            </a>
            <span className="text-muted-foreground">
              {t(`${KEY}.credits.licence.${group.licence}`)} ·{' '}
              {t(`${KEY}.credits.banks`, {
                count: banks.filter((bank) => bank.group === group.id).length,
              })}
            </span>
          </li>
        ))}
      </ul>
    </section>
  )
}

/** Search and the collection, bank, fit and favourite filters. */
function Filters({
  state,
  actions,
}: Pick<ReturnType<typeof usePatchLibrary>, 'state' | 'actions'>) {
  const { t } = useTranslation()
  const shownBanks =
    state.group === null ? state.banks : state.banks.filter((bank) => bank.group === state.group)
  return (
    <div className="flex flex-col gap-2">
      <input
        type="search"
        aria-label={t(`${KEY}.search`)}
        placeholder={t(`${KEY}.search`)}
        className={cn(inputClass, 'w-full')}
        value={state.query}
        onChange={(event) => actions.setQuery(event.target.value)}
      />
      <div className="grid grid-cols-2 gap-2">
        <label className={labelClass}>
          {t(`${KEY}.group`)}
          <select
            className={cn(inputClass, 'w-full')}
            value={state.group ?? ''}
            onChange={(event) => actions.setGroup(event.target.value || null)}
          >
            <option value="">{t(`${KEY}.allGroups`)}</option>
            {state.groups.map((group) => (
              <option key={group.id} value={group.id}>
                {group.name}
              </option>
            ))}
          </select>
        </label>
        <label className={labelClass}>
          {t(`${KEY}.bank`)}
          <select
            className={cn(inputClass, 'w-full')}
            value={state.bank ?? ''}
            onChange={(event) => actions.setBank(event.target.value || null)}
          >
            <option value="">{t(`${KEY}.allBanks`)}</option>
            {shownBanks.map((bank) => (
              <option key={bank.id} value={bank.id}>
                {bank.name}
              </option>
            ))}
          </select>
        </label>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <Switch
          label={t(`${KEY}.asWritten`)}
          checked={state.fitWithin !== null}
          onChange={(on) => actions.setFitWithin(on ? [] : null)}
        />
        <Switch
          label={t('patches.favouritesOnly')}
          checked={state.favouritesOnly}
          onChange={actions.setFavouritesOnly}
        />
      </div>
    </div>
  )
}

export function LibraryView() {
  const { t } = useTranslation()
  const device = useDevice()
  const { state, actions } = usePatchLibrary()
  const [error, dismissError] = useDismissable(state.error)
  const { open } = state

  const download = async (made: Promise<PatchLibraryExport>) => {
    const result = await made
    if (result.ok) device.download(result.bytes, result.fileName, 'application/octet-stream')
  }

  return (
    <div className="flex min-w-0 flex-col gap-4">
      <p className="text-sm text-muted-foreground">{t(`${KEY}.intro`)}</p>
      {error && (
        <Toast tone="error" onDismiss={dismissError}>
          {tKey(t, `errors.${error}`)}
        </Toast>
      )}
      {state.status === 'loading' && (
        <p role="status" className="text-sm text-muted-foreground">
          {t(`${KEY}.loading`)}
        </p>
      )}
      {state.status === 'ready' && (
        <>
          <div className="grid gap-4 md:grid-cols-[minmax(15rem,20rem)_minmax(0,1fr)] md:gap-6">
            <div className="flex min-w-0 flex-col gap-2">
              <Filters state={state} actions={actions} />
              <p role="status" className="text-sm text-muted-foreground">
                {t(`${KEY}.count`, { count: state.results.length })}
              </p>
              {state.results.length > 0 ? (
                <VoiceList
                  rows={state.results}
                  openId={open?.entry.id ?? null}
                  onOpen={(id) => void actions.openVoice(id)}
                />
              ) : (
                <p className="text-sm text-muted-foreground">{t(`${KEY}.noMatch`)}</p>
              )}
            </div>
            <div className="min-w-0">
              {open ? (
                <OpenVoice
                  open={open}
                  favourite={state.favourites.has(open.entry.id)}
                  onFavourite={() => void actions.toggleFavourite(open.entry.id)}
                  onExportVoice={() => void download(actions.exportVoice(open.entry.id))}
                  onExportBank={() => void download(actions.exportBank(open.bank.id))}
                />
              ) : (
                <p className="text-sm text-muted-foreground">{t(`${KEY}.choose`)}</p>
              )}
            </div>
          </div>
          <Credits groups={state.groups} banks={state.banks} />
        </>
      )}
    </div>
  )
}
