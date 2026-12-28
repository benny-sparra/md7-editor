/**
 * Home (docs/plan/sets-build.md §2): a welcome, then one panel of every set, in this browser or on
 * the open card (`SetList`). New set from card brings a card in as a new set and New set from zip a
 * shared or exported one, both in New set's menu (docs/plan/set-zip-import.md). The open card has a
 * menu in the panel's header, and its problems and mic takes under the sets.
 */
import { ChevronDown, Plus } from 'lucide-react'
import { useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'

import type { CardController } from '@/hooks/use-card'
import type { SetController } from '@/hooks/use-set'
import type { ImportedZip, SetsController } from '@/hooks/use-sets'
import type { SetOnCard } from '@/lib/sets/drift'
import type { SetId, SetRecord } from '@/lib/sets/types'
import { useDevice } from '@/lib/device/device-provider'
import { CardDetails, CardMenu } from '@/components/card/card-section'
import { useSetOnCard } from '@/components/card/set-on-card'
import { errorMessage } from '@/components/messages'
import { ConfirmDialog } from '@/components/ui/confirm-dialog'
import { Button, Panel } from '@/components/ui/controls'
import { Toast } from '@/components/ui/toast'
import { DiscIcon } from '@/components/ui/disc'
import { RowMenu } from '@/components/ui/row-menu'
import { ImportCardDialog } from './import-card-dialog'
import { NameDialog } from './name-dialog'
import { SetList } from './set-list'
import { SetsHero } from './sets-hero'
import { VersionsDialog } from './versions-dialog'

/** Files a zip's manifest uses that couldn't be added; its other issues are about the manifest. */
const skippedFiles = (imported: ImportedZip) =>
  imported.issues.filter((issue) => !issue.code.startsWith('manifest.')).length

type Naming =
  { kind: 'create' } | { kind: 'rename'; set: SetRecord } | { kind: 'duplicate'; set: SetRecord }

export function SetsScreen({
  sets,
  set,
  card,
  standings,
  onOpenGuide,
}: {
  sets: SetsController
  set: SetController
  card: CardController
  /** Each Set's standing on the open card. */
  standings: ReadonlyMap<SetId, SetOnCard>
  /** Opens the "MD-7 Screen" window. */
  onOpenGuide: () => void
}) {
  const { t } = useTranslation()
  const [naming, setNaming] = useState<Naming | null>(null)
  const [removing, setRemoving] = useState<SetRecord | null>(null)
  const [exporting, setExporting] = useState(false)
  const [viewingVersions, setViewingVersions] = useState(false)
  const [askingImport, setAskingImport] = useState(false)
  const zipInput = useRef<HTMLInputElement>(null)
  const [importingZip, setImportingZip] = useState(false)
  const [importedZip, setImportedZip] = useState<ImportedZip | null>(null)
  const { status, error } = sets.state
  const active = set.state.record
  const onCard = useSetOnCard(card, set)
  const device = useDevice()

  const saveName = async (name: string) => {
    const current = naming
    setNaming(null)
    if (!current) return
    if (current.kind === 'create') await sets.actions.create(name)
    else if (current.kind === 'rename') {
      // Edits not saved yet go first, so the rename doesn't race them.
      await set.actions.flush()
      await sets.actions.rename(current.set.id, name)
    } else {
      await set.actions.flush()
      await sets.actions.duplicate(current.set.id, name)
    }
  }

  const exportZip = async (id: string) => {
    setExporting(true)
    await set.actions.flush()
    await sets.actions.exportZip(id)
    setExporting(false)
  }

  const importZip = async (file: File) => {
    setImportedZip(null)
    setImportingZip(true)
    // Edits not saved yet go first, since the new Set becomes active.
    await set.actions.flush()
    const imported = await sets.actions.importZip(file, t('sets.defaultName'))
    setImportingZip(false)
    if (imported) setImportedZip(imported)
  }

  const namingTitle = !naming
    ? ''
    : naming.kind === 'create'
      ? t('sets.createTitle')
      : naming.kind === 'rename'
        ? t('sets.renameTitle', { name: naming.set.name })
        : t('sets.duplicateTitle', { name: naming.set.name })
  const namingInitial = !naming
    ? ''
    : naming.kind === 'create'
      ? t('sets.defaultName')
      : naming.kind === 'rename'
        ? naming.set.name
        : t('sets.copyName', { name: naming.set.name })

  return (
    <div className="flex flex-col gap-4">
      <SetsHero set={set} onOpenGuide={onOpenGuide} />
      <Panel
        title={t('sets.list')}
        labelledBy="sets-heading"
        actions={
          // A split button: New set, and an attached arrow with the other ways to make one and the ways to
          // open a card.
          <div className="flex flex-wrap items-center gap-2">
            <CardMenu card={card} />
            <div className="inline-flex items-stretch">
              <Button
                variant="primary"
                icon={<Plus size={16} aria-hidden />}
                className="relative rounded-r-none focus-visible:z-10"
                onClick={() => setNaming({ kind: 'create' })}
              >
                {t('sets.create')}
              </Button>
              <span aria-hidden className="w-px bg-on-accent/50" />
              <RowMenu
                label={t('sets.newMenu')}
                variant="primary"
                icon={<ChevronDown size={16} aria-hidden />}
                className="relative rounded-l-none px-1.5 focus-visible:z-10"
                items={[
                  {
                    label: t('sets.importCard'),
                    onSelect: () => setAskingImport(true),
                    disabled: !onCard.importCard || !device.cardSupport.picker,
                    description: !device.cardSupport.picker
                      ? t('unsupported.title')
                      : !onCard.importCard
                        ? t('errors.card.busy')
                        : undefined,
                  },
                  {
                    label: t('sets.importZip.button'),
                    onSelect: () => zipInput.current?.click(),
                    disabled: importingZip,
                    description: importingZip ? t('sets.importZip.busy') : undefined,
                  },
                  // Opening a card shows its sets; it makes none here.
                  {
                    label: t('card.sets.open'),
                    onSelect: () => void card.actions.open(),
                    disabled: !onCard.importCard || !device.cardSupport.picker,
                    description: !device.cardSupport.picker
                      ? t('unsupported.title')
                      : !onCard.importCard
                        ? t('errors.card.busy')
                        : undefined,
                  },
                  {
                    label: t('card.usb.connect'),
                    onSelect: () => void card.actions.openDevice(),
                    disabled: !onCard.importCard,
                    description: onCard.importCard ? undefined : t('errors.card.busy'),
                  },
                ]}
              />
              <input
                ref={zipInput}
                type="file"
                accept=".zip,application/zip"
                aria-label={t('sets.importZip.input')}
                tabIndex={-1}
                hidden
                onChange={(event) => {
                  const file = event.target.files?.[0]
                  event.target.value = ''
                  if (file) void importZip(file)
                }}
              />
            </div>
          </div>
        }
      >
        {/* Toasts: they float over the page rather than sit in it. */}
        {error && (
          <Toast tone="error" onDismiss={sets.actions.clearError}>
            {t(`sets.errorAction.${error.action}`)} {errorMessage(t, error.code)}
          </Toast>
        )}
        {set.state.error && (
          <Toast tone="error" onDismiss={set.actions.clearError}>
            {t(`sets.errorAction.${set.state.error.action}`)}{' '}
            {errorMessage(t, set.state.error.code)}
          </Toast>
        )}
        {onCard.status}
        {exporting && <Toast icon={<DiscIcon turning />}>{t('sets.exporting')}</Toast>}
        {importingZip && <Toast icon={<DiscIcon turning />}>{t('sets.importZip.importing')}</Toast>}
        {importedZip && (
          <Toast onDismiss={() => setImportedZip(null)} autoDismiss>
            {t('sets.importZip.done', { name: importedZip.name })}
            {skippedFiles(importedZip) > 0 &&
              ` ${t('card.importSet.skipped', { count: skippedFiles(importedZip) })}`}
          </Toast>
        )}
        {status === 'loading' ? (
          <p role="status" className="text-sm text-muted-foreground">
            {t('sets.loading')}
          </p>
        ) : (
          <SetList
            sets={sets}
            set={set}
            apply={onCard.apply}
            updateSet={onCard.updateSet}
            saveAsNew={onCard.saveAsNew}
            card={card}
            standings={standings}
            menuFor={(item, selected) => [
              ...(selected && set.state.status === 'ready'
                ? [{ label: t('sets.versions.open'), onSelect: () => setViewingVersions(true) }]
                : []),
              { label: t('sets.rename'), onSelect: () => setNaming({ kind: 'rename', set: item }) },
              {
                label: t('sets.duplicate'),
                onSelect: () => setNaming({ kind: 'duplicate', set: item }),
              },
              ...(exporting
                ? []
                : [{ label: t('sets.export'), onSelect: () => void exportZip(item.id) }]),
              { label: t('sets.remove'), onSelect: () => setRemoving(item), danger: true },
            ]}
          />
        )}
        <CardDetails card={card} />
      </Panel>

      {onCard.dialog}
      {askingImport && (
        <ImportCardDialog
          onChoose={() => {
            setAskingImport(false)
            onCard.importCard?.()
          }}
          onClose={() => setAskingImport(false)}
        />
      )}
      {viewingVersions && active && (
        <VersionsDialog name={active.name} set={set} onClose={() => setViewingVersions(false)} />
      )}
      {naming && (
        <NameDialog
          title={namingTitle}
          initial={namingInitial}
          onSave={(name) => void saveName(name)}
          onCancel={() => setNaming(null)}
        />
      )}
      <ConfirmDialog
        open={removing !== null}
        title={t('sets.removeTitle', { name: removing?.name ?? '' })}
        confirmLabel={t('sets.removeConfirm')}
        closeLabel={t('common.close')}
        onCancel={() => setRemoving(null)}
        onConfirm={() => {
          const target = removing
          setRemoving(null)
          if (target) void sets.actions.remove(target.id)
        }}
      >
        {t('sets.removeBody', { name: removing?.name ?? '' })}
      </ConfirmDialog>
    </div>
  )
}
