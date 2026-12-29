/**
 * The Import dialog, shared by the Samples and Pads screens. One copy sits around both screens,
 * so a queue still running, the tray and the options for the next files stay put when the dialog
 * closes or the screen changes. Each screen's Import button opens it, and so does audio dragged
 * onto either screen; the Samples screen lists the import queue and the Library through it.
 * The Record dialog sits here too, so a take carries on if the screen changes under it, and it goes
 * through the same queue (docs/plan/recording.md).
 */
import { createContext, useContext, useMemo, useRef, useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'

import { useImport, type ImportResult } from '@/hooks/use-import'
import type { CardController } from '@/hooks/use-card'
import type { SetController } from '@/hooks/use-set'
import { useSlots } from '@/hooks/use-slots'
import { useTurntableTracks } from '@/hooks/use-turntable-tracks'
import { useWorkspace } from '@/hooks/use-workspace'
import { fillEmptyKeys } from '@/lib/card/model'
import { KIT_EMPTY } from '@/lib/card/types'
import type { BundleSource } from '@/lib/workspace/sample-bundle'
import { currentRoute, navigate } from '@/components/shell/route'
import { Dialog } from '@/components/ui/dialog'
import { carriesFiles, droppedFiles } from './dropped-files'
import { ImportPanel } from './import-panel'
import { RecordDialog, type RecordedTake } from './record-dialog'

export interface Importer {
  /** The import queue, and the Library it adds to. */
  imports: ReturnType<typeof useImport>
  /** Opens the Import dialog. */
  open: () => void
  /** How many times files have gone into the queue: it goes up with each batch. */
  added: number
  /** Opens the Record dialog. */
  record: () => void
  /** The take just recorded and saved, for the Samples screen to open in the editor. */
  recorded: RecordedTake | null
  /** Called once it's open, so it isn't opened again. */
  onRecordedOpened: () => void
}

const ImporterContext = createContext<Importer | null>(null)

/** The shared Import dialog, or null outside the screens that have it. */
export function useImporter(): Importer | null {
  return useContext(ImporterContext)
}

interface ImportScopeProps {
  card: CardController
  set: SetController
  /** Whether audio dragged onto the page opens the dialog: on the screens that import. */
  dropHere: boolean
  /** New samples go straight into free slots, as the Pads screen wants. */
  autoSlot: boolean
  children: ReactNode
}

export function ImportScope({ card, set, dropHere, autoSlot, children }: ImportScopeProps) {
  const { t } = useTranslation()
  const imports = useImport()
  const slots = useSlots(set)
  const turntable = useTurntableTracks(card)
  const workspace = useWorkspace()
  const askedPersist = useRef(false)
  const [open, setOpen] = useState(false)
  // Files are being dragged over the page.
  const [over, setOver] = useState(false)
  const [incoming, setIncoming] = useState<{ key: number; sources: BundleSource[] } | null>(null)
  const [added, setAdded] = useState(0)
  const [recording, setRecording] = useState(false)
  const [recorded, setRecorded] = useState<RecordedTake | null>(null)
  const ready = set.state.status === 'ready'
  const { info, files } = set.state
  // The Library samples the Set's slots already play, by id.
  const inSet = useMemo(
    () => new Set(info.slots.map((record) => files[record.file.toLowerCase()])),
    [info.slots, files],
  )

  const putOnPads = (filled: number[]) => {
    set.actions.edit((current) => fillEmptyKeys(current, filled))
    setOpen(false)
    navigate('kit')
    // Focus moves to the screen that shows them, not back to the button that opened the dialog.
    requestAnimationFrame(() => document.getElementById('main')?.focus())
  }

  /** Asks once for storage the browser won't clear by itself, when there's first something to keep. */
  const askPersist = () => {
    if (askedPersist.current || workspace.state.usage?.persisted) return
    askedPersist.current = true
    void workspace.actions.requestPersistence()
  }

  /** Saves a take as any other file is imported. */
  const saveTake = (file: File) =>
    new Promise<ImportResult>((resolve) => {
      askPersist()
      imports.actions.add([file], { suggestRoles: true, onSettled: resolve })
      setAdded((count) => count + 1)
    })

  return (
    <ImporterContext
      value={{
        imports,
        open: () => setOpen(true),
        added,
        record: () => setRecording(true),
        recorded,
        onRecordedOpened: () => setRecorded(null),
      }}
    >
      <div
        className="contents"
        {...(dropHere
          ? {
              onDragOver: (event: React.DragEvent) => {
                if (!carriesFiles(event.dataTransfer)) return
                event.preventDefault()
                event.dataTransfer.dropEffect = 'copy'
                setOver(true)
                setOpen(true)
              },
              onDragLeave: (event: React.DragEvent) => {
                // Only on leaving the page, not on passing from one part of it to another.
                const to = event.relatedTarget as Node | null
                if (!to || !event.currentTarget.parentElement?.contains(to)) setOver(false)
              },
              onDrop: (event: React.DragEvent) => {
                if (!carriesFiles(event.dataTransfer)) return
                event.preventDefault()
                setOver(false)
                void droppedFiles(event.dataTransfer).then((sources) =>
                  setIncoming((current) => ({ key: (current?.key ?? 0) + 1, sources })),
                )
              },
            }
          : {})}
      >
        {children}
        {/* Kept mounted while closed, so the tray and the options outlast it. */}
        <Dialog
          open={open}
          title={t('import.title')}
          tone="signal"
          onClose={() => {
            setOpen(false)
            setOver(false)
          }}
          className="w-[min(64rem,calc(100vw-1rem))]"
        >
          <div className="p-4">
            <ImportPanel
              state={imports.state}
              actions={imports.actions}
              slots={ready ? slots.state.rows : null}
              slotActions={slots.actions}
              onPutOnPads={ready && set.state.info.kit.includes(KIT_EMPTY) ? putOnPads : null}
              onFirstImport={askPersist}
              turntable={turntable}
              incoming={incoming}
              over={over}
              onAdded={() => setAdded((count) => count + 1)}
              autoSlot={autoSlot}
              inSet={inSet}
            />
          </div>
        </Dialog>
      </div>
      {recording && (
        <RecordDialog
          save={saveTake}
          onClose={() => setRecording(false)}
          onSaved={(take) => {
            setRecording(false)
            setRecorded(take)
            // Back to the screen that opens it, if the browser's Back button left it.
            if (currentRoute() !== 'samples') navigate('samples')
          }}
        />
      )}
    </ImporterContext>
  )
}
