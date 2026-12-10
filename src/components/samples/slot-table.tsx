/** The slot list (docs/v1-spec.md §5.1): slots 258–359, every one shown unless filtered to filled. */
import { Scissors, Star } from 'lucide-react'
import { Fragment, useId, useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import type { TFunction } from 'i18next'

import type { SetController } from '@/hooks/use-set'
import type { SlotsState } from '@/hooks/use-slots'
import type { SlotNumber } from '@/lib/card/types'
import { formatRate, formatSeconds } from '@/components/format'
import { issueMessage, kitKeyName } from '@/components/messages'
import { inputClass } from '@/components/ui/controls'
import { IconButton } from '@/components/ui/icon-button'
import { InfoTip } from '@/components/ui/info-tip'
import { ModeSignpost } from '@/components/ui/mode-signpost'
import { RowMenu } from '@/components/ui/row-menu'
import { Switch } from '@/components/ui/switch'
import { matchesEveryWord, searchWords } from '@/lib/text-search'
import { cn } from '@/lib/utils'
import { AuditionButton } from './audition-button'
import type { AuditionController } from './types'

type SlotRow = SlotsState['rows'][number]

/** Frames the MD-7 plays after the trim; an end of 0 means the end of the file. */
function playedFrames(record: NonNullable<SlotRow['record']>): number {
  const end = record.end === 0 ? record.frames : record.end
  return Math.max(0, end - record.start)
}

/** A transpose in words: whole octaves as octaves, anything else in semitones. */
function describeTranspose(t: TFunction, semitones: number): string {
  const direction = semitones > 0 ? 'up' : 'down'
  const size = Math.abs(semitones)
  return size % 12 === 0
    ? t(`slots.octaves.${direction}`, { count: size / 12 })
    : t(`slots.semitones.${direction}`, { count: size })
}

interface SlotTableProps {
  set: SetController
  rows: SlotRow[]
  audition: AuditionController
  onTrim: (slot: SlotNumber) => void
  /** Closes the open editor, as its own close button does: a slot's name toggles it. */
  onCloseEditor: () => void
  onPick: (slot: SlotNumber) => void
  onClear: (slot: SlotNumber) => void
  onFavourite: (slot: SlotNumber) => void
  /** Opens the tag picker for the Library sample in a slot. */
  onTags: (slot: SlotNumber, sampleId: string) => void
  /** A slot's editor, folded out in a row beneath that slot. */
  expanded?: { slot: SlotNumber; content: ReactNode } | null
}

/** A warning or error icon beside the name, only when a slot has a problem; it opens the details. */
function IssueTip({ row }: { row: SlotRow }) {
  const { t } = useTranslation()
  if (row.issues.length === 0) return null
  const errors = row.issues.filter((issue) => issue.severity === 'error').length
  const warnings = row.issues.length - errors
  const label = [
    errors > 0 && t('slots.errors', { count: errors }),
    warnings > 0 && t('slots.warnings', { count: warnings }),
  ]
    .filter(Boolean)
    .join(', ')
  return (
    <InfoTip tone={errors > 0 ? 'error' : 'warning'} label={label} className="-my-1 shrink-0">
      <ul className="flex flex-col gap-1">
        {row.issues.map((issue, index) => (
          <li key={index}>{issueMessage(t, issue)}</li>
        ))}
      </ul>
    </InfoTip>
  )
}

/*
 * On a narrow table some columns give way so the row menu stays in view without scrolling:
 * Format and Tuning first, then Length on a phone. The name then takes what is left and truncates.
 */
const WIDE_ONLY = '@max-3xl:hidden'
const ROOMY_ONLY = '@max-lg:hidden'

export function SlotTable({
  set,
  rows,
  audition,
  onTrim,
  onCloseEditor,
  expanded = null,
  onPick,
  onClear,
  onTags,
  onFavourite,
}: SlotTableProps) {
  const { t, i18n } = useTranslation()
  // Tags… in a slot's menu, which needs the slot's file to be a Library sample.
  const tagsItem = (slot: SlotNumber, sampleId: string | undefined) =>
    sampleId
      ? { label: t('tagPicker.button'), onSelect: () => onTags(slot, sampleId) }
      : {
          label: t('tagPicker.button'),
          disabled: true,
          description: t('tagPicker.notInLibrary'),
          onSelect: () => {},
        }
  const foldId = useId()

  // The editor folds out beneath its slot, across every column.
  const fold = ({ slot, content }: { slot: SlotNumber; content: ReactNode }) => (
    <tr id={`${foldId}-${slot}`} data-fold={slot} className="bg-tone-samples-wash">
      <td colSpan={8} className="p-0">
        {/* As wide as the visible scroll area, and pinned to its left, when the table is wider. */}
        <div className="sticky left-0 w-[100cqi] px-2 pt-1 pb-3">{content}</div>
      </td>
    </tr>
  )
  const [filledOnly, setFilledOnly] = useState(false)
  const [favouritesOnly, setFavouritesOnly] = useState(false)
  const [query, setQuery] = useState('')
  const words = searchWords(query)
  const shown = rows.filter(
    (row) =>
      (!filledOnly || row.record) &&
      (!favouritesOnly || row.favourite) &&
      matchesEveryWord(words, [String(row.slot), row.record && row.displayName, row.record?.file]),
  )
  const store = set.state.source

  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center justify-end gap-4">
        <div className="mr-auto flex items-center gap-1">
          <p role="status" className="text-sm text-muted-foreground">
            {t('slots.count', {
              count: shown.length,
              filled: shown.filter((row) => row.record).length,
            })}
          </p>
          <ModeSignpost data="slots" />
        </div>
        <Switch label={t('slots.filledOnly')} checked={filledOnly} onChange={setFilledOnly} />
        <Switch
          label={t('slots.favouritesOnly')}
          checked={favouritesOnly}
          onChange={setFavouritesOnly}
        />
        <input
          type="search"
          aria-label={t('slots.search')}
          placeholder={t('slots.search')}
          className={cn(inputClass, 'w-56')}
          value={query}
          onChange={(event) => setQuery(event.target.value)}
        />
      </div>
      <div className="@container relative overflow-x-auto">
        <table className="w-full text-left text-sm">
          <caption className="sr-only">{t('slots.caption')}</caption>
          <thead className="border-b border-border-strong font-display text-[10px] tracking-[0.14em] text-muted-foreground uppercase">
            <tr>
              <th scope="col" className="w-10 px-2 py-1.5">
                <span className="sr-only">{t('slots.col.favourite')}</span>
              </th>
              <th scope="col" className="w-10 px-2 py-1.5">
                <span className="sr-only">{t('slots.col.play')}</span>
              </th>
              <th scope="col" className="px-2 py-1.5">
                {t('slots.col.slot')}
              </th>
              <th scope="col" className="px-2 py-1.5">
                {t('slots.col.name')}
              </th>
              <th scope="col" className={cn('px-2 py-1.5', ROOMY_ONLY)}>
                {t('slots.col.length')}
              </th>
              <th scope="col" className={cn('px-2 py-1.5', WIDE_ONLY)}>
                {t('slots.col.format')}
              </th>
              <th scope="col" className={cn('px-2 py-1.5', WIDE_ONLY)}>
                {t('slots.col.tune')}
              </th>
              <th scope="col" className="px-2 py-1.5">
                <span className="sr-only">{t('slots.col.actions')}</span>
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {expanded && !shown.some((row) => row.slot === expanded.slot) && fold(expanded)}
            {shown.map((row) => {
              const { record, slot } = row
              const playing = audition.state.playing === `slot:${slot}`
              const open = expanded?.slot === slot
              return (
                <Fragment key={slot}>
                  <tr
                    data-slot={slot}
                    draggable={Boolean(record)}
                    onDragStart={(event) => {
                      event.dataTransfer.setData('application/x-md7-slot', String(slot))
                      event.dataTransfer.effectAllowed = 'link'
                    }}
                    // A click anywhere on an empty row assigns it; the row's menu is the keyboard route,
                    // so skip clicks that land in the menu to avoid opening twice.
                    onClick={
                      record
                        ? undefined
                        : (event) => {
                            if (!(event.target as Element).closest('button, [role="menu"]'))
                              onPick(slot)
                          }
                    }
                    className={cn(
                      'group transition-colors',
                      playing ? 'bg-accent/10' : open ? 'bg-tone-samples-wash' : 'hover:bg-surface',
                      // The open slot and its editor read as one row.
                      open && 'border-b-0',
                      !record && 'cursor-pointer text-muted-foreground',
                    )}
                  >
                    <td className="px-2 py-1">
                      {record && (
                        <IconButton
                          variant="quiet"
                          className="px-1.5"
                          aria-pressed={row.favourite}
                          label={t('slots.favourite', { name: row.displayName })}
                          icon={
                            <Star
                              size={16}
                              aria-hidden
                              className={
                                row.favourite ? 'fill-glow text-glow' : 'text-muted-foreground'
                              }
                            />
                          }
                          onClick={() => onFavourite(slot)}
                        />
                      )}
                    </td>
                    <td className="px-2 py-1">
                      {record && (
                        <AuditionButton
                          playing={playing}
                          label={t('slots.audition', { slot })}
                          onPlay={() => store && void audition.actions.playSlot(store, record)}
                          onStop={audition.actions.stop}
                        />
                      )}
                    </td>
                    <th
                      scope="row"
                      className={cn(
                        'px-2 py-1.5 font-mono text-base',
                        record ? 'text-glow' : 'text-muted-foreground',
                      )}
                    >
                      {slot}
                    </th>
                    {record ? (
                      <>
                        <td className="max-w-56 px-2 py-1.5 @max-3xl:w-full @max-3xl:max-w-0">
                          <span className="flex items-center gap-1 text-heading">
                            <button
                              type="button"
                              aria-label={t('slots.openEditor', { name: row.displayName, slot })}
                              aria-expanded={open}
                              aria-controls={open ? `${foldId}-${slot}` : undefined}
                              onClick={() => (open ? onCloseEditor() : onTrim(slot))}
                              className="min-w-0 cursor-pointer truncate rounded-xs text-left underline-offset-2 hover:underline"
                            >
                              {row.displayName}
                            </button>
                            <IssueTip row={row} />
                          </span>
                          <span className="flex items-center gap-1.5">
                            <span className="truncate font-mono text-xs" title={record.file}>
                              {record.file}
                            </span>
                            {row.kitKeys.length > 0 && (
                              <span className="shrink-0 rounded-xs border border-border-strong px-1 font-mono text-[10px] leading-4 whitespace-nowrap">
                                {t('slots.onKeys', {
                                  keys: row.kitKeys.map(kitKeyName).join(', '),
                                })}
                              </span>
                            )}
                          </span>
                        </td>
                        <td className={cn('px-2 py-1.5 whitespace-nowrap', ROOMY_ONLY)}>
                          <span className="inline-flex items-center gap-1.5">
                            {formatSeconds(
                              t,
                              playedFrames(record),
                              record.sample_rate_hz,
                              i18n.language,
                            )}
                            {(record.start !== 0 || record.end !== 0) && (
                              <Scissors
                                size={12}
                                role="img"
                                aria-label={t('slots.trimmed')}
                                className="text-muted-foreground"
                              >
                                <title>{t('slots.trimmed')}</title>
                              </Scissors>
                            )}
                          </span>
                        </td>
                        <td className={cn('px-2 py-1.5 whitespace-nowrap', WIDE_ONLY)}>
                          {formatRate(t, record.sample_rate_hz, record.channels, i18n.language)}
                        </td>
                        <td className={cn('px-2 py-1.5 text-xs whitespace-nowrap', WIDE_ONLY)}>
                          {row.semitones === 0 && row.cents === 0 ? (
                            '—'
                          ) : (
                            <>
                              {row.semitones !== 0 && (
                                <span className="block">{describeTranspose(t, row.semitones)}</span>
                              )}
                              {row.cents !== 0 && (
                                <span
                                  className={cn(
                                    'block',
                                    row.semitones !== 0 && 'text-muted-foreground',
                                  )}
                                >
                                  {t(row.cents > 0 ? 'slots.sharp' : 'slots.flat', {
                                    count: Math.abs(row.cents),
                                  })}
                                </span>
                              )}
                            </>
                          )}
                        </td>
                      </>
                    ) : (
                      // One cell per column rather than a span, so the columns a narrow table hides
                      // hide here too and the menus stay lined up. The rest of the row stays blank.
                      <>
                        <td className="px-2 py-1.5">{t('slots.empty')}</td>
                        {[ROOMY_ONLY, WIDE_ONLY, WIDE_ONLY].map((hide, index) => (
                          // oxlint-disable-next-line jsx-a11y/control-has-associated-label -- a blank cell, not a control
                          <td key={index} className={hide} />
                        ))}
                      </>
                    )}
                    <td className="px-2 py-1 text-right">
                      <RowMenu
                        label={t('slots.menu', { slot })}
                        items={
                          record
                            ? [
                                { label: t('slots.action.trim'), onSelect: () => onTrim(slot) },
                                {
                                  label: row.favourite
                                    ? t('slots.action.unfavourite')
                                    : t('slots.action.favourite'),
                                  onSelect: () => onFavourite(slot),
                                },
                                tagsItem(slot, set.state.files[record.file.toLowerCase()]),
                                { label: t('slots.action.replace'), onSelect: () => onPick(slot) },
                                {
                                  label: t('slots.action.clear'),
                                  onSelect: () => onClear(slot),
                                  danger: true,
                                },
                              ]
                            : [{ label: t('slots.action.assign'), onSelect: () => onPick(slot) }]
                        }
                      />
                    </td>
                  </tr>
                  {open && fold(expanded)}
                </Fragment>
              )
            })}
            {shown.length === 0 && (
              <tr>
                <td colSpan={8} className="px-2 py-3 text-muted-foreground">
                  {t('slots.noMatch')}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  )
}
