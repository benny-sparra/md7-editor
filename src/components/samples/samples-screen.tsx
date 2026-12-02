/** F2: the slot list, the import queue and the sample library (docs/v1-spec.md §5). */
import { useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'

import type { CardController } from '@/hooks/use-card'
import { useAudition } from '@/hooks/use-audition'
import { useImport } from '@/hooks/use-import'
import { useSlots } from '@/hooks/use-slots'
import { useWorkspace } from '@/hooks/use-workspace'
import type { SlotNumber } from '@/lib/card/types'
import { CardError, NeedsCard } from '@/components/card/card-screen'
import { errorMessage } from '@/components/messages'
import { Notice } from '@/components/ui/controls'
import { ImportPanel } from './import-panel'
import { LibraryPanel } from './library-panel'
import { SlotPicker } from './slot-picker'
import { SlotTable } from './slot-table'
import { TrimEditor } from './trim-editor'

export function SamplesScreen({ card }: { card: CardController }) {
  const { t } = useTranslation()
  const slots = useSlots(card)
  const imports = useImport()
  const audition = useAudition()
  const workspace = useWorkspace()
  const [trimming, setTrimming] = useState<SlotNumber | null>(null)
  const [picking, setPicking] = useState<SlotNumber | null>(null)
  const askedPersist = useRef(false)
  const ready = card.state.status === 'ready'

  const trimRow = slots.state.rows.find((row) => row.slot === trimming && row.record)
  const pickRow = slots.state.rows.find((row) => row.slot === picking)

  const onFirstImport = () => {
    if (askedPersist.current || workspace.state.usage?.persisted) return
    askedPersist.current = true
    void workspace.actions.requestPersistence()
  }

  return (
    <div className="flex flex-col gap-4">
      <h2 className="text-xl">{t('slots.title')}</h2>
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <div className="flex min-w-0 flex-col gap-4">
          {ready ? (
            <>
              <CardError card={card} />
              {slots.state.error && (
                <Notice tone="error" role="alert">
                  {t('slots.errorFor', { slot: slots.state.error.slot })}{' '}
                  {errorMessage(t, slots.state.error.code)}
                </Notice>
              )}
              {pickRow && (
                <SlotPicker
                  key={pickRow.slot}
                  card={card}
                  slot={pickRow.slot}
                  replacing={Boolean(pickRow.record)}
                  samples={imports.state.samples}
                  actions={slots.actions}
                  onDone={() => setPicking(null)}
                />
              )}
              {trimRow?.record && (
                <TrimEditor
                  key={trimRow.slot}
                  card={card}
                  record={trimRow.record}
                  wav={trimRow.wav}
                  actions={slots.actions}
                  audition={audition}
                  onClose={() => setTrimming(null)}
                />
              )}
              <SlotTable
                card={card}
                rows={slots.state.rows}
                audition={audition}
                onTrim={(slot) => {
                  setPicking(null)
                  setTrimming(slot)
                }}
                onPick={(slot) => {
                  setTrimming(null)
                  setPicking(slot)
                }}
                onClear={(slot) => {
                  if (trimming === slot) setTrimming(null)
                  slots.actions.clear(slot)
                }}
              />
            </>
          ) : (
            <NeedsCard card={card} />
          )}
        </div>
        <div className="flex flex-col gap-4">
          <ImportPanel
            state={imports.state}
            actions={imports.actions}
            onFirstImport={onFirstImport}
          />
          <LibraryPanel
            state={imports.state}
            actions={imports.actions}
            slots={ready ? slots.state.rows : null}
            slotActions={slots.actions}
            audition={audition}
            workspace={workspace.state}
          />
        </div>
      </div>
    </div>
  )
}
