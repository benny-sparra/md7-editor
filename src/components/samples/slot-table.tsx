/** The slot list (docs/v1-spec.md §5.1): slots 258–359, with empty ones collapsed. */
import { CircleAlert, Eraser, FilePlus2, Play, Scissors, Square, TriangleAlert } from 'lucide-react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'

import type { CardController } from '@/hooks/use-card'
import type { SlotsState } from '@/hooks/use-slots'
import type { SlotNumber } from '@/lib/card/types'
import { formatRate, formatSeconds } from '@/components/format'
import { issueMessage, kitKeyName } from '@/components/messages'
import { Badge, Button } from '@/components/ui/controls'
import { cn } from '@/lib/utils'
import type { AuditionController } from './types'

type SlotRow = SlotsState['rows'][number]

interface SlotTableProps {
  card: CardController
  rows: SlotRow[]
  audition: AuditionController
  onTrim: (slot: SlotNumber) => void
  onPick: (slot: SlotNumber) => void
  onClear: (slot: SlotNumber) => void
}

function IssueBadges({ row }: { row: SlotRow }) {
  const { t } = useTranslation()
  const errors = row.issues.filter((issue) => issue.severity === 'error')
  const warnings = row.issues.filter((issue) => issue.severity !== 'error')
  const title = (list: typeof row.issues) => list.map((issue) => issueMessage(t, issue)).join('\n')
  return (
    <span className="flex gap-1">
      {errors.length > 0 && (
        <Badge tone="error">
          <CircleAlert size={12} aria-hidden />
          <span title={title(errors)}>{t('slots.errors', { count: errors.length })}</span>
        </Badge>
      )}
      {warnings.length > 0 && (
        <Badge tone="warning">
          <TriangleAlert size={12} aria-hidden />
          <span title={title(warnings)}>{t('slots.warnings', { count: warnings.length })}</span>
        </Badge>
      )}
    </span>
  )
}

export function SlotTable({ card, rows, audition, onTrim, onPick, onClear }: SlotTableProps) {
  const { t, i18n } = useTranslation()
  const [showEmpty, setShowEmpty] = useState(false)
  const used = rows.filter((row) => row.record)
  const empty = rows.length - used.length
  const shown = showEmpty ? rows : used
  const { store } = card.state

  return (
    <div className="flex flex-col gap-2">
      <div className="overflow-x-auto rounded-sm border border-border">
        <table className="w-full text-left text-sm">
          <caption className="sr-only">{t('slots.caption')}</caption>
          <thead className="bg-raised text-xs text-muted-foreground">
            <tr>
              <th scope="col" className="w-10 px-2 py-1.5">
                <span className="sr-only">{t('slots.col.play')}</span>
              </th>
              <th scope="col" className="px-2 py-1.5">
                {t('slots.col.slot')}
              </th>
              <th scope="col" className="px-2 py-1.5">
                {t('slots.col.name')}
              </th>
              <th scope="col" className="px-2 py-1.5">
                {t('slots.col.length')}
              </th>
              <th scope="col" className="px-2 py-1.5">
                {t('slots.col.format')}
              </th>
              <th scope="col" className="px-2 py-1.5">
                {t('slots.col.trim')}
              </th>
              <th scope="col" className="px-2 py-1.5">
                {t('slots.col.tune')}
              </th>
              <th scope="col" className="px-2 py-1.5">
                {t('slots.col.keys')}
              </th>
              <th scope="col" className="px-2 py-1.5">
                {t('slots.col.issues')}
              </th>
              <th scope="col" className="px-2 py-1.5">
                <span className="sr-only">{t('slots.col.actions')}</span>
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {shown.map((row) => {
              const { record, slot } = row
              const playing = audition.state.playing === `slot:${slot}`
              return (
                <tr
                  key={slot}
                  data-slot={slot}
                  draggable={Boolean(record)}
                  onDragStart={(event) => {
                    event.dataTransfer.setData('application/x-md7-slot', String(slot))
                    event.dataTransfer.effectAllowed = 'link'
                  }}
                  className={
                    playing
                      ? 'bg-accent/15'
                      : record
                        ? 'bg-surface'
                        : 'bg-background text-muted-foreground'
                  }
                >
                  <td className="px-2 py-1">
                    {record && (
                      <button
                        type="button"
                        aria-label={playing ? t('audition.stop') : t('slots.audition', { slot })}
                        aria-pressed={playing}
                        onClick={() =>
                          playing
                            ? audition.actions.stop()
                            : store && void audition.actions.playSlot(store, record)
                        }
                        className={cn(
                          'flex size-7 items-center justify-center rounded-full',
                          playing ? 'machined-accent text-on-accent' : 'machined text-glow',
                        )}
                      >
                        {playing ? (
                          <Square size={11} aria-hidden fill="currentColor" />
                        ) : (
                          <Play size={12} aria-hidden fill="currentColor" className="ml-0.5" />
                        )}
                      </button>
                    )}
                  </td>
                  <th scope="row" className="px-2 py-1.5 font-mono text-heading">
                    {slot}
                  </th>
                  {record ? (
                    <>
                      <td className="max-w-56 px-2 py-1.5">
                        <span className="block text-heading">{row.displayName}</span>
                        <span className="block truncate font-mono text-xs" title={record.file}>
                          {record.file}
                        </span>
                      </td>
                      <td className="px-2 py-1.5 whitespace-nowrap">
                        {formatSeconds(t, record.frames, record.sample_rate_hz, i18n.language)}
                      </td>
                      <td className="px-2 py-1.5 whitespace-nowrap">
                        {formatRate(t, record.sample_rate_hz, record.channels, i18n.language)}
                      </td>
                      <td className="px-2 py-1.5 text-xs whitespace-nowrap">
                        {record.start === 0 && record.end === 0 ? (
                          t('slots.trimFull')
                        ) : (
                          <span className="font-mono">
                            {t('slots.trimRange', {
                              start: record.start,
                              end: record.end === 0 ? t('trim.endOfFile') : record.end,
                            })}
                          </span>
                        )}
                      </td>
                      <td className="px-2 py-1.5 font-mono text-xs whitespace-nowrap">
                        {row.semitones === 0 && row.cents === 0
                          ? '—'
                          : t('slots.tuneValue', {
                              semitones: row.semitones > 0 ? `+${row.semitones}` : row.semitones,
                              cents: row.cents > 0 ? `+${row.cents}` : row.cents,
                            })}
                      </td>
                      <td className="px-2 py-1.5 text-xs">
                        {row.kitKeys.map(kitKeyName).join(', ') || '—'}
                      </td>
                      <td className="px-2 py-1.5">
                        <IssueBadges row={row} />
                      </td>
                    </>
                  ) : (
                    <td colSpan={7} className="px-2 py-1.5">
                      {t('slots.empty')}
                    </td>
                  )}
                  <td className="px-2 py-1.5">
                    <div className="flex justify-end gap-1">
                      {record && (
                        <Button
                          variant="quiet"
                          aria-label={t('slots.trim', { slot })}
                          icon={<Scissors size={14} aria-hidden />}
                          onClick={() => onTrim(slot)}
                        />
                      )}
                      <Button
                        variant="quiet"
                        aria-label={
                          record ? t('slots.replace', { slot }) : t('slots.assign', { slot })
                        }
                        icon={<FilePlus2 size={14} aria-hidden />}
                        onClick={() => onPick(slot)}
                      />
                      {record && (
                        <Button
                          variant="quiet"
                          aria-label={t('slots.clear', { slot })}
                          icon={<Eraser size={14} aria-hidden />}
                          onClick={() => onClear(slot)}
                        />
                      )}
                    </div>
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
      {empty > 0 && (
        <Button variant="quiet" aria-expanded={showEmpty} onClick={() => setShowEmpty(!showEmpty)}>
          {showEmpty ? t('slots.hideEmpty') : t('slots.showEmpty', { count: empty })}
        </Button>
      )}
    </div>
  )
}
