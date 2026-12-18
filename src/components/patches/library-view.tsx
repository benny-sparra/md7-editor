/**
 * The Patches screen's DX7 libraries view (docs/plan/sound-library.md): other people's DX7 voices,
 * laid out as the MD-7 patches view is. The collections and their banks run down the side as one
 * tab stop; beside them, search and the fit and favourite switches over a table of voices. A
 * voice's name folds out its MD-7 fit and the read-only DX7 panel beneath its row, and its menu
 * copies it to My patches or exports it.
 * Credits for each collection close the view.
 */
import { ChevronRight, ExternalLink, Star, X } from 'lucide-react'
import { Fragment, useId, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'

import {
  usePatchLibrary,
  type PatchLibraryExport,
  type PatchLibraryOpenVoice,
  type PatchLibraryRow,
  type PatchLibraryState,
} from '@/hooks/use-patch-library'
import type { CopyResult } from '@/hooks/use-my-patches'
import { useDevice } from '@/lib/device/device-provider'
import type { Dx7Voice } from '@/lib/patches/dx7'
import { cn } from '@/lib/utils'
import { errorMessage, tKey } from '@/components/messages'
import { Badge, Button, Notice, inputClass } from '@/components/ui/controls'
import { IconButton } from '@/components/ui/icon-button'
import { InfoTip } from '@/components/ui/info-tip'
import { RowMenu } from '@/components/ui/row-menu'
import { Switch } from '@/components/ui/switch'
import { Toast, useDismissable } from '@/components/ui/toast'
import { Dx7Panel } from './dx7-panel'
import { LibrarySidebar, type LibraryPlace } from './library-sidebar'

const KEY = 'patches.library'
/** Rows drawn at a time: the whole library is over a thousand, each with its menu. */
const PAGE = 200

const headClass = 'px-2 py-1.5'

/**
 * A voice folded out beneath its row: a button that shows the settings the MD-7 ignores, a close
 * icon as the sample editor has, and its DX7 settings. Copy, exports and Send are in the row's menu.
 */
function VoiceDetails({ open, onClose }: { open: PatchLibraryOpenVoice; onClose: () => void }) {
  const { t } = useTranslation()
  const ignoredId = useId()
  const [showIgnored, setShowIgnored] = useState(false)
  const { entry, bank } = open
  const { fit } = entry
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        {fit.length === 0 ? (
          <p className="text-sm text-glow">{t(`${KEY}.fit.asWritten`)}</p>
        ) : (
          <Button
            variant="quiet"
            aria-expanded={showIgnored}
            aria-controls={ignoredId}
            icon={
              <ChevronRight
                size={16}
                aria-hidden
                className={cn('motion-safe:transition-transform', showIgnored && 'rotate-90')}
              />
            }
            onClick={() => setShowIgnored(!showIgnored)}
          >
            {t(`${KEY}.fit.show`, { count: fit.length })}
          </Button>
        )}
        <IconButton
          variant="quiet"
          size="icon"
          className="ml-auto"
          label={t('common.close')}
          icon={<X size={16} aria-hidden />}
          onClick={onClose}
        />
      </div>
      {showIgnored && fit.length > 0 && (
        <div
          id={ignoredId}
          className="flex flex-col gap-2 rounded-sm border border-border bg-background p-3"
        >
          <p className="text-sm text-foreground">{t(`${KEY}.fit.ignored`)}</p>
          <ul className="flex flex-wrap gap-1">
            {fit.map((code) => (
              <li key={code}>
                <Badge tone="warning">{t(`${KEY}.fit.code.${code}`)}</Badge>
              </li>
            ))}
          </ul>
        </div>
      )}
      {open.status === 'loading' && (
        <p role="status" className="text-sm text-muted-foreground">
          {t(`${KEY}.loadingBank`, { bank: bank.name })}
        </p>
      )}
      {open.status === 'error' && <Notice tone="error">{tKey(t, `errors.${open.code}`)}</Notice>}
      {open.status === 'ready' && <Dx7Panel voice={open.voice} name={entry.name} />}
    </div>
  )
}

/**
 * One voice: favourite star, its number in the bank, its name (which folds out its details), its
 * bank (unless one bank is chosen), its MD-7 fit and its menu.
 */
function VoiceRow({
  row: { entry, bank, favourite },
  showBank,
  columns,
  foldId,
  open,
  onToggle,
  onFavourite,
  onCopy,
  onExportVoice,
  onExportBank,
}: {
  row: PatchLibraryRow
  showBank: boolean
  /** Columns in the table, so the details can span them all. */
  columns: number
  foldId: string
  /** The voice, when it is the one folded out. */
  open: PatchLibraryOpenVoice | null
  onToggle: () => void
  onFavourite: () => void
  onCopy: () => void
  onExportVoice: () => void
  onExportBank: () => void
}) {
  const { t } = useTranslation()
  const { name } = entry
  const detailsId = `${foldId}-${entry.id}`
  const blocked = open?.status === 'ready' && open.voiceExportBlocked !== null
  const nameRef = useRef<HTMLButtonElement>(null)
  return (
    <Fragment>
      <tr className={cn('transition-colors', open ? 'bg-surface' : 'hover:bg-surface')}>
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
            onClick={onFavourite}
          />
        </td>
        <th scope="row" className="px-2 py-1.5 font-mono text-base font-normal text-glow">
          {entry.slot + 1}
        </th>
        <td className="max-w-0 px-2 py-1.5">
          <button
            ref={nameRef}
            type="button"
            aria-label={t('patches.showSettings', { name })}
            aria-expanded={open !== null}
            aria-controls={open ? detailsId : undefined}
            onClick={onToggle}
            className="block max-w-full cursor-pointer truncate rounded-xs text-left font-mono text-heading underline-offset-2 hover:underline"
          >
            {name}
          </button>
        </td>
        {showBank && (
          <td className="max-w-0 truncate px-2 py-1.5 text-xs text-muted-foreground">
            {bank.name}
          </td>
        )}
        <td
          className={cn(
            'px-2 py-1.5 text-xs whitespace-nowrap',
            entry.fit.length === 0 ? 'text-glow' : 'text-muted-foreground',
          )}
        >
          {entry.fit.length === 0
            ? t(`${KEY}.asWritten`)
            : t(`${KEY}.ignored`, { count: entry.fit.length })}
        </td>
        <td className="px-2 py-1 text-right">
          <RowMenu
            label={t('patches.menu', { name })}
            items={[
              { label: t(`${KEY}.copy`), onSelect: onCopy },
              {
                label: t(`${KEY}.exportVoice`),
                onSelect: onExportVoice,
                disabled: blocked,
                description: blocked ? t(`${KEY}.exportVoiceBlocked`) : undefined,
              },
              { label: t(`${KEY}.exportBank`), onSelect: onExportBank },
              {
                label: t(`${KEY}.send`),
                onSelect: () => {},
                disabled: true,
                description: t(`${KEY}.sendBlocked`),
              },
            ]}
          />
        </td>
      </tr>
      {open && (
        <tr id={detailsId} className="bg-surface">
          <td colSpan={columns} className="px-2 pt-1 pb-3">
            <VoiceDetails
              open={open}
              onClose={() => {
                onToggle()
                // The panel goes, so focus returns to the name that opened it.
                nameRef.current?.focus()
              }}
            />
          </td>
        </tr>
      )}
    </Fragment>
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
        className="font-display text-sm font-semibold tracking-[0.14em] text-muted-foreground uppercase"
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

export function LibraryView({
  onCopy,
}: {
  /** Keeps a copy of a voice in My patches. */
  onCopy: (name: string, voice: Dx7Voice) => Promise<CopyResult>
}) {
  const { t } = useTranslation()
  const device = useDevice()
  const { state, actions } = usePatchLibrary()
  const [error, dismissError] = useDismissable(state.error)
  const foldId = useId()
  const { open } = state

  // Rows shown, reset to one page whenever the filters change.
  const filters = JSON.stringify([
    state.query,
    state.group,
    state.bank,
    state.fitWithin,
    state.favouritesOnly,
  ])
  const [paged, setPaged] = useState({ filters, limit: PAGE })
  const limit = paged.filters === filters ? paged.limit : PAGE

  const download = async (made: Promise<PatchLibraryExport>) => {
    const result = await made
    if (result.ok) device.download(result.bytes, result.fileName, 'application/octet-stream')
  }

  // What the last copy did. `at` tells two copies apart, so each is announced.
  const [copied, setCopied] = useState<{ result: CopyResult; at: number } | null>(null)
  const copy = async ({ id, name }: PatchLibraryRow['entry']) => {
    const voice = await actions.readVoice(id)
    if (!voice) return
    const result = await onCopy(name, voice)
    setCopied((last) => ({ result, at: (last?.at ?? 0) + 1 }))
  }

  const place: LibraryPlace = state.bank
    ? { kind: 'bank', id: state.bank, group: state.group ?? '' }
    : state.group
      ? { kind: 'group', id: state.group }
      : { kind: 'all' }
  const choose = (next: LibraryPlace) => {
    actions.setGroup(next.kind === 'all' ? null : next.kind === 'group' ? next.id : next.group)
    actions.setBank(next.kind === 'bank' ? next.id : null)
  }
  const showBank = state.bank === null
  const columns = showBank ? 6 : 5
  const shown = state.results.slice(0, limit)

  const toast = error && (
    <Toast tone="error" onDismiss={dismissError}>
      {tKey(t, `errors.${error}`)}
    </Toast>
  )

  return (
    <div className="flex min-w-0 flex-col gap-4">
      {state.status !== 'ready' && toast}
      {state.status === 'loading' && (
        <p role="status" className="text-sm text-muted-foreground">
          {t(`${KEY}.loading`)}
        </p>
      )}
      {state.status === 'ready' && (
        <>
          <div className="grid gap-4 md:grid-cols-[15rem_minmax(0,1fr)] md:gap-6">
            {/* Search sits over the banks, as it covers them all; the counts show where it matched. */}
            <div className="flex min-w-0 flex-col gap-3 md:sticky md:top-4 md:self-start">
              <input
                type="search"
                aria-label={t(`${KEY}.search`)}
                placeholder={t(`${KEY}.search`)}
                className={cn(inputClass, 'w-full')}
                value={state.query}
                onChange={(event) => actions.setQuery(event.target.value)}
              />
              {/* With collections open the list is long: it scrolls on its own, never pushing the table away. */}
              <div className="-m-1 max-h-48 overflow-y-auto p-1 md:max-h-[calc(100dvh-5.5rem)]">
                <LibrarySidebar
                  groups={state.groups}
                  banks={state.banks}
                  sizes={state.sizes}
                  counts={state.counts}
                  matched={state.matched}
                  value={place}
                  onChoose={choose}
                />
              </div>
            </div>
            <div className="flex min-w-0 flex-col gap-2">
              <div className="flex flex-wrap items-center justify-end gap-4">
                <p role="status" className="mr-auto text-sm text-muted-foreground">
                  {t(`${KEY}.count`, { count: state.results.length })}
                </p>
                <InfoTip label={t(`${KEY}.about`)} className="-my-1 shrink-0">
                  {t(`${KEY}.intro`)}
                </InfoTip>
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
              {toast}
              {copied && (
                <Toast
                  key={copied.at}
                  tone={copied.result.ok ? 'info' : 'error'}
                  onDismiss={() => setCopied(null)}
                  autoDismiss={copied.result.ok}
                >
                  {copied.result.ok
                    ? t(`${KEY}.copied`, { name: copied.result.name })
                    : errorMessage(t, copied.result.code)}
                </Toast>
              )}
              <div
                key={JSON.stringify(place)}
                className="relative overflow-x-auto motion-safe:animate-enter"
              >
                <table className="w-full min-w-[34rem] table-fixed text-left text-sm">
                  <caption className="sr-only">{t(`${KEY}.list`)}</caption>
                  <colgroup>
                    <col className="w-12" />
                    <col className="w-14" />
                    <col />
                    {showBank && <col className="w-44" />}
                    <col className="w-32" />
                    <col className="w-12" />
                  </colgroup>
                  <thead className="border-b border-border-strong font-display text-[10px] tracking-[0.14em] text-muted-foreground uppercase">
                    <tr>
                      <th scope="col" className={headClass}>
                        <span className="sr-only">{t('patches.col.favourite')}</span>
                      </th>
                      <th scope="col" className={headClass}>
                        {t('patches.col.number')}
                      </th>
                      <th scope="col" className={headClass}>
                        {t(`${KEY}.col.name`)}
                      </th>
                      {showBank && (
                        <th scope="col" className={headClass}>
                          {t('patches.col.bank')}
                        </th>
                      )}
                      <th scope="col" className={headClass}>
                        {t(`${KEY}.col.fit`)}
                      </th>
                      <th scope="col" className={headClass}>
                        <span className="sr-only">{t('patches.col.actions')}</span>
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {shown.map((row) => (
                      <VoiceRow
                        key={row.entry.id}
                        row={row}
                        showBank={showBank}
                        columns={columns}
                        foldId={foldId}
                        open={open?.entry.id === row.entry.id ? open : null}
                        onToggle={() =>
                          open?.entry.id === row.entry.id
                            ? actions.closeVoice()
                            : void actions.openVoice(row.entry.id)
                        }
                        onFavourite={() => void actions.toggleFavourite(row.entry.id)}
                        onCopy={() => void copy(row.entry)}
                        onExportVoice={() => void download(actions.exportVoice(row.entry.id))}
                        onExportBank={() => void download(actions.exportBank(row.bank.id))}
                      />
                    ))}
                    {shown.length === 0 && (
                      <tr>
                        <td colSpan={columns} className="px-2 py-3 text-muted-foreground">
                          {t(`${KEY}.noMatch`)}
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
              {state.results.length > limit && (
                <div className="flex flex-wrap items-center gap-3 pt-1">
                  <p className="text-sm text-muted-foreground">
                    {t(`${KEY}.shown`, { shown: limit, count: state.results.length })}
                  </p>
                  <Button onClick={() => setPaged({ filters, limit: limit + PAGE })}>
                    {t(`${KEY}.more`)}
                  </Button>
                </div>
              )}
            </div>
          </div>
          <Credits groups={state.groups} banks={state.banks} />
        </>
      )}
    </div>
  )
}
