/** The local sample library: samples kept in this browser, ready to put on any card (§3). */
import { Play, Square, Trash2 } from 'lucide-react'
import { useId, useState } from 'react'
import { useTranslation } from 'react-i18next'

import type { ImportActions, ImportState } from '@/hooks/use-import'
import type { SlotsActions, SlotsState } from '@/hooks/use-slots'
import type { WorkspaceState } from '@/hooks/use-workspace'
import { formatBytes, formatRate, formatSeconds } from '@/components/format'
import { errorMessage } from '@/components/messages'
import { Button, Notice, Panel, inputClass } from '@/components/ui/controls'
import type { AuditionController } from './types'

interface LibraryPanelProps {
  state: ImportState
  actions: ImportActions
  /** Free slots to offer, or null when no card is open. */
  slots: SlotsState['rows'] | null
  slotActions: SlotsActions
  audition: AuditionController
  workspace: WorkspaceState
}

function AddToSlot({
  sampleId,
  name,
  free,
  slotActions,
}: {
  sampleId: string
  name: string
  free: number[]
  slotActions: SlotsActions
}) {
  const { t } = useTranslation()
  const [slot, setSlot] = useState<number | null>(null)
  const [busy, setBusy] = useState(false)
  const chosen = slot !== null && free.includes(slot) ? slot : free[0]
  if (chosen === undefined) return <span className="text-xs">{t('library.noFreeSlot')}</span>
  return (
    <span className="flex items-center gap-1">
      <select
        aria-label={t('library.slotFor', { name })}
        className={inputClass}
        value={chosen}
        onChange={(event) => setSlot(Number(event.target.value))}
      >
        {free.map((value) => (
          <option key={value} value={value}>
            {value}
          </option>
        ))}
      </select>
      <Button
        disabled={busy}
        onClick={() => {
          setBusy(true)
          void slotActions.assignSample(chosen, sampleId).finally(() => setBusy(false))
        }}
      >
        {t('library.addToSlot')}
      </Button>
    </span>
  )
}

export function LibraryPanel({
  state,
  actions,
  slots,
  slotActions,
  audition,
  workspace,
}: LibraryPanelProps) {
  const { t, i18n } = useTranslation()
  const headingId = useId()
  const free = slots?.filter((row) => !row.record).map((row) => row.slot) ?? []
  const { usage } = workspace

  return (
    <Panel title={t('library.title')} labelledBy={headingId}>
      <input
        type="search"
        aria-label={t('library.search')}
        placeholder={t('library.search')}
        className={`${inputClass} mb-3 w-full`}
        value={state.query.text ?? ''}
        onChange={(event) => actions.setQuery({ ...state.query, text: event.target.value })}
      />
      {state.error && (
        <Notice tone="error" role="alert" className="mb-2">
          {errorMessage(t, state.error)}
        </Notice>
      )}
      {state.samples.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t('library.empty')}</p>
      ) : (
        <ul aria-label={t('library.list')} className="flex flex-col divide-y divide-border">
          {state.samples.map((sample) => {
            const playing = audition.state.playing === `sample:${sample.id}`
            const { info } = sample.md7
            return (
              <li key={sample.id} className="flex flex-col gap-1 py-2 text-sm">
                <div className="flex items-start justify-between gap-2">
                  <span className="min-w-0">
                    <span className="block truncate text-heading">{sample.name}</span>
                    <span className="block text-xs text-muted-foreground">
                      {formatSeconds(t, info.frames, info.sampleRate, i18n.language)} ·{' '}
                      {formatRate(t, info.sampleRate, info.channels, i18n.language)}
                    </span>
                  </span>
                  <span className="flex shrink-0 gap-1">
                    <Button
                      variant="quiet"
                      aria-label={
                        playing ? t('audition.stop') : t('library.audition', { name: sample.name })
                      }
                      icon={
                        playing ? <Square size={14} aria-hidden /> : <Play size={14} aria-hidden />
                      }
                      onClick={() =>
                        playing
                          ? audition.actions.stop()
                          : void audition.actions.playSample(sample.id)
                      }
                    />
                    <Button
                      variant="quiet"
                      aria-label={t('library.remove', { name: sample.name })}
                      icon={<Trash2 size={14} aria-hidden />}
                      onClick={() => void actions.removeSample(sample.id)}
                    />
                  </span>
                </div>
                {slots && (
                  <AddToSlot
                    sampleId={sample.id}
                    name={sample.name}
                    free={free}
                    slotActions={slotActions}
                  />
                )}
              </li>
            )
          })}
        </ul>
      )}
      {usage && (
        <p className="mt-3 text-xs text-muted-foreground">
          {t('library.usage', {
            used: formatBytes(t, usage.used, i18n.language),
            quota: formatBytes(t, usage.quota, i18n.language),
          })}{' '}
          {usage.persisted ? t('library.persisted') : t('library.notPersisted')}
        </p>
      )}
    </Panel>
  )
}
