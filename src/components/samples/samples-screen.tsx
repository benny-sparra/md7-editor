/** F2: the slot list, the import queue and the sample library (docs/v1-spec.md §5). */
import { useId, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'

import type { CardController } from '@/hooks/use-card'
import type { SetController } from '@/hooks/use-set'
import { useAudition } from '@/hooks/use-audition'
import { ConfirmDialog } from '@/components/ui/confirm-dialog'
import { useImport } from '@/hooks/use-import'
import { useSlots } from '@/hooks/use-slots'
import { useWorkspace } from '@/hooks/use-workspace'
import type { SlotNumber } from '@/lib/card/types'
import { CardError, NeedsCard } from '@/components/card/card-gate'
import { errorMessage } from '@/components/messages'
import { Notice } from '@/components/ui/controls'
import { Rocker } from '@/components/ui/rocker'
import { ImportPanel } from './import-panel'
import { LibraryPanel } from './library-panel'
import { SlotPicker } from './slot-picker'
import { SlotTable } from './slot-table'
import { TrimEditor } from './trim-editor'

const TABS = ['slots', 'import', 'library'] as const
type Tab = (typeof TABS)[number]

export function SamplesScreen({ card, set }: { card: CardController; set: SetController }) {
  const { t } = useTranslation()
  const slots = useSlots(set)
  const imports = useImport()
  const audition = useAudition()
  const workspace = useWorkspace()
  const [trimming, setTrimming] = useState<SlotNumber | null>(null)
  const [picking, setPicking] = useState<SlotNumber | null>(null)
  const [clearing, setClearing] = useState<SlotNumber | null>(null)
  const [tab, setTab] = useState<Tab>('slots')
  const tabsId = useId()
  const askedPersist = useRef(false)
  // SET4 gates on the active Set alone. Until then the card must be open and its Set loaded.
  const ready = card.state.status === 'ready' && set.state.status === 'ready'
  const setLoading = card.state.status === 'ready' && !ready

  const trimRow = slots.state.rows.find((row) => row.slot === trimming && row.record)
  const pickRow = slots.state.rows.find((row) => row.slot === picking)

  const onFirstImport = () => {
    if (askedPersist.current || workspace.state.usage?.persisted) return
    askedPersist.current = true
    void workspace.actions.requestPersistence()
  }

  return (
    // Fill the page height, and reach 1rem into its bottom padding, so the tab rail's divider ends as
    // far above the footer as it starts below the nav.
    <div className="flex flex-1 flex-col gap-4">
      <h2 className="sr-only">{t('slots.title')}</h2>
      <div className="grid gap-4 md:-mb-4 md:flex-1 md:grid-cols-[9rem_minmax(0,1fr)] md:gap-6">
        <div>
          <Rocker
            vertical
            label={t('slots.tabs')}
            idBase={tabsId}
            value={tab}
            onChange={setTab}
            items={TABS.map((name) => ({
              id: name,
              label: (
                <>
                  {t(`slots.tab.${name}`)}
                  {name === 'library' && (
                    <span className="ml-1.5 font-mono font-normal tracking-normal opacity-70">
                      {imports.state.samples.length}
                    </span>
                  )}
                </>
              ),
            }))}
          />
        </div>
        <div
          role="tabpanel"
          id={`${tabsId}-${tab}-panel`}
          aria-labelledby={`${tabsId}-${tab}`}
          key={tab}
          className="min-w-0 motion-safe:animate-enter"
        >
          {tab === 'slots' && (
            <div className="flex min-w-0 flex-col gap-4">
              {ready ? (
                <>
                  <CardError card={card} />
                  {slots.state.error && (
                    <Notice tone="error" role="alert">
                      {slots.state.error.slot !== null &&
                        `${t('slots.errorFor', { slot: slots.state.error.slot })} `}
                      {errorMessage(t, slots.state.error.code)}
                    </Notice>
                  )}
                  {pickRow && (
                    <SlotPicker
                      key={pickRow.slot}
                      set={set}
                      slot={pickRow.slot}
                      replacing={Boolean(pickRow.record)}
                      samples={imports.state.samples}
                      actions={slots.actions}
                      audition={audition}
                      onDone={() => setPicking(null)}
                    />
                  )}
                  <SlotTable
                    set={set}
                    rows={slots.state.rows}
                    audition={audition}
                    expanded={
                      trimRow?.record
                        ? {
                            slot: trimRow.slot,
                            content: (
                              <TrimEditor
                                key={trimRow.slot}
                                set={set}
                                record={trimRow.record}
                                wav={trimRow.wav}
                                rows={slots.state.rows}
                                actions={slots.actions}
                                audition={audition}
                                onClose={() => setTrimming(null)}
                              />
                            ),
                          }
                        : null
                    }
                    onFavourite={(slot) => void slots.actions.toggleFavourite(slot)}
                    onTrim={(slot) => {
                      setPicking(null)
                      setTrimming(slot)
                    }}
                    onPick={(slot) => {
                      setTrimming(null)
                      setPicking(slot)
                    }}
                    onClear={setClearing}
                  />
                  <ConfirmDialog
                    open={clearing !== null}
                    title={t('slots.clearTitle', { slot: clearing })}
                    confirmLabel={t('slots.action.clear')}
                    closeLabel={t('common.close')}
                    onCancel={() => setClearing(null)}
                    onConfirm={() => {
                      if (clearing === null) return
                      if (trimming === clearing) setTrimming(null)
                      slots.actions.clear(clearing)
                      setClearing(null)
                    }}
                  >
                    {t('slots.clearBody', {
                      name:
                        slots.state.rows.find((row) => row.slot === clearing)?.displayName ?? '',
                    })}
                  </ConfirmDialog>
                </>
              ) : setLoading ? (
                <p role="status" className="text-sm text-muted-foreground">
                  {t('app.loadingScreen')}
                </p>
              ) : (
                <NeedsCard card={card} />
              )}
            </div>
          )}
          {tab === 'import' && (
            <ImportPanel
              state={imports.state}
              actions={imports.actions}
              slots={ready ? slots.state.rows : null}
              slotActions={slots.actions}
              onFirstImport={onFirstImport}
            />
          )}
          {tab === 'library' && (
            <LibraryPanel
              state={imports.state}
              actions={imports.actions}
              slots={ready ? slots.state.rows : null}
              slotActions={slots.actions}
              audition={audition}
              workspace={workspace.state}
            />
          )}
        </div>
      </div>
    </div>
  )
}
