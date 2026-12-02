/** F2: the slot list, the import queue and the sample library (docs/v1-spec.md §5). */
import { useId, useRef, useState, type KeyboardEvent } from 'react'
import { useTranslation } from 'react-i18next'

import type { CardController } from '@/hooks/use-card'
import { useAudition } from '@/hooks/use-audition'
import { useImport } from '@/hooks/use-import'
import { useSlots } from '@/hooks/use-slots'
import { useWorkspace } from '@/hooks/use-workspace'
import type { SlotNumber } from '@/lib/card/types'
import { CardError, NeedsCard } from '@/components/card/card-gate'
import { errorMessage } from '@/components/messages'
import { Notice } from '@/components/ui/controls'
import { cn } from '@/lib/utils'
import { ImportPanel } from './import-panel'
import { LibraryPanel } from './library-panel'
import { SlotPicker } from './slot-picker'
import { SlotTable } from './slot-table'
import { TrimEditor } from './trim-editor'

const TABS = ['slots', 'import', 'library'] as const
type Tab = (typeof TABS)[number]

export function SamplesScreen({ card }: { card: CardController }) {
  const { t } = useTranslation()
  const slots = useSlots(card)
  const imports = useImport()
  const audition = useAudition()
  const workspace = useWorkspace()
  const [trimming, setTrimming] = useState<SlotNumber | null>(null)
  const [picking, setPicking] = useState<SlotNumber | null>(null)
  const [tab, setTab] = useState<Tab>('slots')
  const tabsId = useId()
  const askedPersist = useRef(false)
  const ready = card.state.status === 'ready'

  const trimRow = slots.state.rows.find((row) => row.slot === trimming && row.record)
  const pickRow = slots.state.rows.find((row) => row.slot === picking)

  const onFirstImport = () => {
    if (askedPersist.current || workspace.state.usage?.persisted) return
    askedPersist.current = true
    void workspace.actions.requestPersistence()
  }

  const onTabKey = (event: KeyboardEvent<HTMLDivElement>) => {
    const step = { ArrowLeft: -1, ArrowRight: 1 }[event.key]
    if (step === undefined) return
    event.preventDefault()
    const next = TABS[(TABS.indexOf(tab) + step + TABS.length) % TABS.length]
    setTab(next)
    document.getElementById(`${tabsId}-${next}`)?.focus()
  }

  return (
    <div className="flex flex-col gap-4">
      <h2 className="text-xl">{t('slots.title')}</h2>
      <div
        role="tablist"
        aria-label={t('slots.tabs')}
        tabIndex={-1}
        onKeyDown={onTabKey}
        className="flex w-fit gap-1 rounded-sm well p-1"
      >
        {TABS.map((name) => (
          <button
            key={name}
            type="button"
            role="tab"
            id={`${tabsId}-${name}`}
            aria-selected={tab === name}
            aria-controls={`${tabsId}-${name}-panel`}
            tabIndex={tab === name ? 0 : -1}
            onClick={() => setTab(name)}
            className={cn(
              'rounded-xs px-3 py-1 text-sm font-medium',
              tab === name ? 'machined text-heading' : 'text-muted-foreground hover:text-heading',
            )}
          >
            {t(`slots.tab.${name}`)}
            {name === 'library' && (
              <span className="ml-1.5 font-mono text-xs text-muted-foreground">
                {imports.state.samples.length}
              </span>
            )}
          </button>
        ))}
      </div>
      <div
        role="tabpanel"
        id={`${tabsId}-${tab}-panel`}
        aria-labelledby={`${tabsId}-${tab}`}
        className="min-w-0"
      >
        {tab === 'slots' && (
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
        )}
        {tab === 'import' && (
          <ImportPanel
            state={imports.state}
            actions={imports.actions}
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
  )
}
