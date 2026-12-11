/** F2: the slot list, the import queue and the sample library (docs/v1-spec.md §5). */
import { useId, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'

import type { CardController } from '@/hooks/use-card'
import type { SetController } from '@/hooks/use-set'
import type { SetsController } from '@/hooks/use-sets'
import { useAudition } from '@/hooks/use-audition'
import { ConfirmDialog } from '@/components/ui/confirm-dialog'
import { useImport } from '@/hooks/use-import'
import { useSlots } from '@/hooks/use-slots'
import { useTurntableTracks } from '@/hooks/use-turntable-tracks'
import { useWorkspace } from '@/hooks/use-workspace'
import { fillEmptyKeys } from '@/lib/card/model'
import { KIT_EMPTY, type SlotNumber } from '@/lib/card/types'
import { CardError } from '@/components/card/card-gate'
import { NeedsSet } from '@/components/sets/needs-set'
import { errorMessage } from '@/components/messages'
import { navigate } from '@/components/shell/route'
import { Rocker } from '@/components/ui/rocker'
import { Toast, useDismissable } from '@/components/ui/toast'
import { ImportPanel } from './import-panel'
import { LibraryPanel } from './library-panel'
import { SlotPicker } from './slot-picker'
import { SlotTable } from './slot-table'
import { TagsDialog } from './tags-dialog'
import { TrimEditor } from './trim-editor'

const TABS = ['slots', 'import', 'library'] as const
type Tab = (typeof TABS)[number]

export function SamplesScreen({
  card,
  sets,
  set,
}: {
  card: CardController
  sets: SetsController
  set: SetController
}) {
  const { t } = useTranslation()
  const slots = useSlots(set)
  const [slotError, dismissSlotError] = useDismissable(slots.state.error)
  const imports = useImport()
  const turntable = useTurntableTracks(card)
  const audition = useAudition()
  const workspace = useWorkspace()
  const [trimming, setTrimming] = useState<SlotNumber | null>(null)
  // The open editor's close, which asks first about an unsaved edit.
  const closeEditor = useRef<() => void>(null)
  const [picking, setPicking] = useState<SlotNumber | null>(null)
  const [clearing, setClearing] = useState<SlotNumber | null>(null)
  // The sample whose tags are open from a slot's menu, and the slot's name for the title.
  const [tagging, setTagging] = useState<{ sampleId: string; name: string } | null>(null)
  const [tab, setTab] = useState<Tab>('slots')
  const tabsId = useId()
  const askedPersist = useRef(false)
  // The slots are the active Set's; the card only matters when it's applied.
  const ready = set.state.status === 'ready'
  const setLoading = set.state.status === 'loading'

  // How many Sets use each Library sample, counting the active Set's edits not saved yet.
  const usedIn = useMemo(() => {
    const counts = new Map<string, number>()
    for (const item of sets.state.sets) {
      const files = item.id === set.state.id ? set.state.files : item.files
      for (const id of new Set(Object.values(files))) counts.set(id, (counts.get(id) ?? 0) + 1)
    }
    return counts
  }, [sets.state.sets, set.state.id, set.state.files])

  const trimRow = slots.state.rows.find((row) => row.slot === trimming && row.record)
  const pickRow = slots.state.rows.find((row) => row.slot === picking)

  const putOnPads = (filled: number[]) => {
    set.actions.edit((info) => fillEmptyKeys(info, filled))
    navigate('kit')
    // The button goes with this screen, so focus moves to the one it opened.
    requestAnimationFrame(() => document.getElementById('main')?.focus())
  }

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
                  {slotError && (
                    <Toast tone="error" onDismiss={dismissSlotError}>
                      {slotError.slot !== null &&
                        `${t('slots.errorFor', { slot: slotError.slot })} `}
                      {errorMessage(t, slotError.code)}
                    </Toast>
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
                                closeRef={closeEditor}
                                onTagged={() => void imports.actions.refresh()}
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
                    onCloseEditor={() => closeEditor.current?.()}
                    onPick={(slot) => {
                      setTrimming(null)
                      setPicking(slot)
                    }}
                    onClear={setClearing}
                    onTags={(slot, sampleId) =>
                      setTagging({
                        sampleId,
                        name: slots.state.rows.find((row) => row.slot === slot)?.displayName ?? '',
                      })
                    }
                  />
                  {tagging && (
                    <TagsDialog
                      key={tagging.sampleId}
                      sampleId={tagging.sampleId}
                      name={tagging.name}
                      onClose={() => {
                        setTagging(null)
                        void imports.actions.refresh()
                      }}
                    />
                  )}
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
                <NeedsSet />
              )}
            </div>
          )}
          {tab === 'import' && (
            <ImportPanel
              state={imports.state}
              actions={imports.actions}
              slots={ready ? slots.state.rows : null}
              slotActions={slots.actions}
              onPutOnPads={ready && set.state.info.kit.includes(KIT_EMPTY) ? putOnPads : null}
              onFirstImport={onFirstImport}
              turntable={turntable}
            />
          )}
          {tab === 'library' && (
            <LibraryPanel
              state={imports.state}
              actions={imports.actions}
              slots={ready ? slots.state.rows : null}
              slotActions={slots.actions}
              set={ready ? set : null}
              audition={audition}
              onImport={() => {
                setTab('import')
                // The link goes with the Library, so focus moves to the tab it opened.
                document.getElementById(`${tabsId}-import`)?.focus()
              }}
              usedIn={sets.state.status === 'ready' ? usedIn : undefined}
            />
          )}
        </div>
      </div>
    </div>
  )
}
