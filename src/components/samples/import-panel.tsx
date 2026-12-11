/**
 * Drag in or pick audio files, zips of them or whole folders; each file is converted to an MD-7 WAV
 * and kept in the library (§5.2). A drop zone on the left, and a tray on the right that shows how
 * each file went, puts the new samples in free slots and copies them to the card for the Turntable.
 */
import {
  CheckCircle2,
  CircleAlert,
  Copy,
  Disc3,
  FileAudio,
  FolderOpen,
  Grid3x3,
  ListPlus,
} from 'lucide-react'
import { useId, useState, type DragEvent } from 'react'
import { useTranslation } from 'react-i18next'

import type { ImportActions, ImportState } from '@/hooks/use-import'
import type { SlotsActions, SlotsState } from '@/hooks/use-slots'
import type { TurntableTracksActions, TurntableTracksState } from '@/hooks/use-turntable-tracks'
import { cn } from '@/lib/utils'
import { AUDIO_ACCEPT, expandSources, type BundleSource } from '@/lib/workspace/sample-bundle'
import { errorMessage } from '@/components/messages'
import { Badge, Button, inputClass } from '@/components/ui/controls'
import { DiscIcon, DiscProgress } from '@/components/ui/disc'
import { Toast } from '@/components/ui/toast'
import { TagsPopover } from './tags-popover'

const OPTIONS = ['keep44100', 'mono', 'normalise', 'trimSilence', 'convertPlayable'] as const
type Option = (typeof OPTIONS)[number]

const STEPS = ['add', 'check', 'place'] as const

const ACCEPT = `${AUDIO_ACCEPT},.zip,application/zip`

/** Chromium's folder picker; not in React's input attributes. */
const FOLDER_PICKER = { webkitdirectory: '' } as Record<string, string>

const pickButton =
  'button-secondary inline-flex cursor-pointer items-center gap-2 rounded-sm px-3 py-1.5 text-sm font-medium has-focus-visible:outline-2 has-focus-visible:outline-glow'

/** `file`, with where it sat in a picked or dropped folder, so it can be tagged by folder. */
function withPath(file: File, path: string): BundleSource {
  if (!path.includes('/')) return file
  return { name: file.name, type: file.type, path, arrayBuffer: () => file.arrayBuffer() }
}

/** Every file under a dropped folder, read through the entry API. */
async function filesIn(entry: FileSystemEntry): Promise<BundleSource[]> {
  if (entry.isFile) {
    return new Promise((resolve) =>
      (entry as FileSystemFileEntry).file(
        // `fullPath` starts at the drop, with a leading slash: `/Kits/808/kick.wav`.
        (file) => resolve([withPath(file, entry.fullPath.replace(/^\//, ''))]),
        () => resolve([]),
      ),
    )
  }
  if (!entry.isDirectory) return []
  const reader = (entry as FileSystemDirectoryEntry).createReader()
  const children: FileSystemEntry[] = []
  // A directory reader hands entries over in batches until it returns an empty one.
  for (;;) {
    const batch = await new Promise<FileSystemEntry[]>((resolve) =>
      reader.readEntries(resolve, () => resolve([])),
    )
    if (batch.length === 0) break
    children.push(...batch)
  }
  return (await Promise.all(children.map(filesIn))).flat()
}

/** The files in a drop, walking into folders where the browser lets us. */
async function droppedFiles(transfer: DataTransfer): Promise<BundleSource[]> {
  const entries = [...transfer.items]
    .map((item) => item.webkitGetAsEntry?.())
    .filter((entry): entry is FileSystemEntry => Boolean(entry))
  if (entries.length === 0) return [...transfer.files]
  return (await Promise.all(entries.map(filesIn))).flat()
}

interface ImportPanelProps {
  state: ImportState
  actions: ImportActions
  /** The card's slots, or null when no card is open. */
  slots: SlotsState['rows'] | null
  slotActions: SlotsActions
  /** Puts slots on the empty pads and shows them; null when no pad is empty. */
  onPutOnPads: ((slots: number[]) => void) | null
  /** Called before the first files are added, so the workspace can ask to persist. */
  onFirstImport: () => void
  turntable: { state: TurntableTracksState; actions: TurntableTracksActions }
}

export function ImportPanel({
  state,
  actions,
  slots,
  slotActions,
  onPutOnPads,
  onFirstImport,
  turntable,
}: ImportPanelProps) {
  const { t } = useTranslation()
  const inputId = useId()
  const folderId = useId()
  const headingId = useId()
  const placeHintId = useId()
  const tagHintId = useId()
  const turntableHintId = useId()
  const [left, setLeft] = useState<{ unreadable: string[]; skipped: number } | null>(null)
  const [over, setOver] = useState(false)
  const [options, setOptions] = useState<Record<Option, boolean>>({
    keep44100: false,
    mono: false,
    normalise: false,
    trimSilence: false,
    convertPlayable: false,
  })
  // Samples this tray has already put in slots, so the button doesn't offer them twice.
  const [tagText, setTagText] = useState('')
  const [tagFolders, setTagFolders] = useState(true)
  const [suggestRoles, setSuggestRoles] = useState(true)
  const [placed, setPlaced] = useState<ReadonlySet<string>>(new Set())
  const [placing, setPlacing] = useState(false)
  // The slots this tray filled, for Put on pads.
  const [filledSlots, setFilledSlots] = useState<number[]>([])
  const [added, setAdded] = useState<{ added: number; left: number } | null>(null)
  // Samples this tray has already copied for the Turntable, so they aren't copied twice.
  const [sent, setSent] = useState<ReadonlySet<string>>(new Set())

  const add = async (sources: Iterable<BundleSource>) => {
    // Cleared first, so skipping files again brings a fresh toast rather than leaving the old one.
    setLeft(null)
    const { files, unreadable, skipped } = await expandSources(sources)
    setLeft(unreadable.length || skipped.length ? { unreadable, skipped: skipped.length } : null)
    if (files.length === 0) return
    onFirstImport()
    setAdded(null)
    actions.add(files, {
      ...options,
      tags: tagText.split(','),
      folderTags: tagFolders,
      suggestRoles,
    })
  }

  const onDrop = (event: DragEvent) => {
    event.preventDefault()
    setOver(false)
    void droppedFiles(event.dataTransfer).then(add)
  }

  const { finished, total } = state.progress

  const free = slots?.filter((row) => !row.record).map((row) => row.slot) ?? []
  // Each sample once: a file imported twice in one tray is still one sample.
  const ready = [
    ...new Set(
      state.items.flatMap((item) =>
        (item.status === 'done' || item.status === 'duplicate') &&
        item.sample &&
        !placed.has(item.sample.id)
          ? [item.sample.id]
          : [],
      ),
    ),
  ]

  // Every sample the tray brought in, placed or not, for Tag these….
  const brought = [
    ...new Map(
      state.items.flatMap((item) =>
        (item.status === 'done' || item.status === 'duplicate') && item.sample
          ? [[item.sample.id, item.sample] as const]
          : [],
      ),
    ).values(),
  ]

  const unsent = brought.filter((sample) => !sent.has(sample.id))

  const sendToTurntable = async () => {
    const written = await turntable.actions.send(
      unsent.map((sample) => ({ id: sample.id, name: sample.name })),
    )
    setSent((current) => new Set([...current, ...written]))
  }

  /** Puts the tray's new samples into free slots, in order, until the slots run out. */
  const placeAll = async () => {
    setPlacing(true)
    const queue = [...free]
    const done = new Set(placed)
    const used: number[] = []
    for (const id of ready) {
      const slot = queue.shift()
      if (slot === undefined) break
      if (await slotActions.assignSample(slot, id)) {
        done.add(id)
        used.push(slot)
      }
    }
    setPlaced(done)
    setFilledSlots((current) => [...current, ...used])
    setAdded({ added: used.length, left: ready.length - used.length })
    setPlacing(false)
  }

  return (
    // Fills the tab panel, so both boxes run as far down as the tab rail's divider.
    <section
      aria-labelledby={headingId}
      className="grid h-full gap-4 md:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)]"
    >
      <h2 id={headingId} className="sr-only">
        {t('import.title')}
      </h2>
      <div className="flex flex-col gap-3">
        <div
          onDragOver={(event) => {
            if (!event.dataTransfer.types.includes('Files')) return
            event.preventDefault()
            setOver(true)
          }}
          onDragLeave={() => setOver(false)}
          onDrop={onDrop}
          className={cn(
            'flex min-h-64 flex-1 flex-col items-center justify-center gap-3 rounded-sm border-dashed well p-6 text-center text-sm',
            over && 'outline-2 outline-glow outline-dashed',
          )}
        >
          <DiscIcon
            size={72}
            turning={state.busy || over}
            className={over ? 'text-glow' : 'text-muted-foreground'}
          />
          <div>
            <p className="text-base font-medium text-heading">{t('import.dropTitle')}</p>
            <p className="mt-1 max-w-prose text-muted-foreground">{t('import.dropFormats')}</p>
          </div>
          <div className="flex flex-wrap justify-center gap-2">
            <label htmlFor={inputId} className={pickButton}>
              <FileAudio size={16} aria-hidden />
              {t('import.choose')}
              <input
                id={inputId}
                type="file"
                multiple
                accept={ACCEPT}
                className="sr-only"
                onChange={(event) => {
                  void add([...(event.target.files ?? [])])
                  event.target.value = ''
                }}
              />
            </label>
            <label htmlFor={folderId} className={pickButton}>
              <FolderOpen size={16} aria-hidden />
              {t('import.chooseFolder')}
              <input
                id={folderId}
                type="file"
                multiple
                {...FOLDER_PICKER}
                className="sr-only"
                onChange={(event) => {
                  void add(
                    [...(event.target.files ?? [])].map((file) =>
                      withPath(file, file.webkitRelativePath),
                    ),
                  )
                  event.target.value = ''
                }}
              />
            </label>
          </div>
        </div>
        {left && (
          <Toast tone="warning" onDismiss={() => setLeft(null)}>
            {left.unreadable.length > 0 && (
              <p>{t('import.unreadableZip', { names: left.unreadable.join(', ') })}</p>
            )}
            {left.skipped > 0 && <p>{t('import.skipped', { count: left.skipped })}</p>}
          </Toast>
        )}
      </div>

      <div className="flex min-w-0 flex-col rounded-sm border border-border bg-surface p-4">
        {total > 0 && (
          <div className="mb-2 flex min-h-8 items-center justify-end gap-2">
            <span className="flex items-center gap-2 text-sm">
              <span
                role="progressbar"
                aria-labelledby={`${headingId}-progress`}
                aria-valuemin={0}
                aria-valuemax={total}
                aria-valuenow={finished}
              >
                <DiscProgress size={18} value={finished / total} />
              </span>
              <span id={`${headingId}-progress`}>{t('import.progress', { finished, total })}</span>
              {!state.busy && (
                <Button variant="quiet" className="px-2 py-1" onClick={actions.clearFinished}>
                  {t('import.clearFinished')}
                </Button>
              )}
            </span>
          </div>
        )}

        {total === 0 ? (
          <div className="text-sm text-muted-foreground">
            <p>{t('import.trayEmpty')}</p>
            <ol className="mt-4 flex flex-col gap-4">
              {STEPS.map((step, index) => (
                <li key={step} className="flex items-start gap-3 leading-relaxed">
                  <span
                    aria-hidden
                    className="inline-flex size-6 shrink-0 items-center justify-center rounded-full border border-accent font-mono text-xs text-heading"
                  >
                    {index + 1}
                  </span>
                  <span>{t(`import.trayStep.${step}`)}</span>
                </li>
              ))}
            </ol>
          </div>
        ) : (
          <ul aria-label={t('import.queue')} className="flex flex-col divide-y divide-border">
            {state.items.map((item) => (
              <li key={item.id} className="flex flex-col gap-0.5 py-1.5 text-sm">
                <span className="flex items-center justify-between gap-2">
                  <span className="min-w-0 truncate text-heading">{item.fileName}</span>
                  <ItemStatus status={item.status} copied={item.copied} />
                </span>
                {item.status === 'error' && item.error && (
                  <span className="text-xs text-muted-foreground">
                    {errorMessage(t, item.error)}
                  </span>
                )}
                {item.status === 'duplicate' && item.sample && (
                  <span className="text-xs text-muted-foreground">
                    {t('import.duplicateOf', { name: item.sample.name })}
                  </span>
                )}
                {(item.sample?.tags ?? item.tags).length > 0 && (
                  <span className="truncate text-xs text-muted-foreground">
                    {t('import.itemTags', { tags: (item.sample?.tags ?? item.tags).join(', ') })}
                  </span>
                )}
                {(item.sample?.role ?? item.role) && (
                  <span className="truncate text-xs text-muted-foreground">
                    {t('import.itemRole', { role: t(`roles.${item.sample?.role ?? item.role!}`) })}
                  </span>
                )}
              </li>
            ))}
          </ul>
        )}
        {brought.length > 0 && (
          <div className="mt-2">
            <TagsPopover
              targets={brought}
              tags={state.tags}
              onTag={(tag, on) =>
                actions.tagSamples(
                  brought.map((sample) => sample.id),
                  tag,
                  on,
                )
              }
              label={t('import.tagTheseTitle', { count: brought.length })}
              text={t('import.tagThese', { count: brought.length })}
            />
          </div>
        )}

        <div className="mt-4 border-t border-border pt-4">
          <fieldset className="flex flex-col gap-2 text-sm">
            <legend className="mb-2 font-medium text-heading">{t('import.tagsTitle')}</legend>
            <input
              type="text"
              aria-label={t('import.tags')}
              aria-describedby={tagHintId}
              className={inputClass}
              value={tagText}
              onChange={(event) => setTagText(event.target.value)}
            />
            <p id={tagHintId} className="text-xs text-muted-foreground">
              {t('import.tagsHint')}
            </p>
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                className="accent-accent"
                checked={tagFolders}
                onChange={(event) => setTagFolders(event.target.checked)}
              />
              {t('import.tagFolders')}
            </label>
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                className="accent-accent"
                checked={suggestRoles}
                onChange={(event) => setSuggestRoles(event.target.checked)}
              />
              {t('import.suggestRoles')}
            </label>
          </fieldset>
        </div>

        <div className="mt-4 border-t border-border pt-4">
          <fieldset className="flex flex-col gap-2 text-sm">
            <legend className="mb-2 font-medium text-heading">{t('import.processingTitle')}</legend>
            {OPTIONS.map((option) => (
              <label key={option} className="flex items-center gap-2">
                <input
                  type="checkbox"
                  className="accent-accent"
                  checked={options[option]}
                  onChange={(event) => setOptions({ ...options, [option]: event.target.checked })}
                />
                {t(`import.option.${option}`)}
              </label>
            ))}
            <p className="mt-1 text-xs text-muted-foreground">{t('import.processingHint')}</p>
          </fieldset>
        </div>
        {added && (
          <Toast onDismiss={() => setAdded(null)} autoDismiss>
            {t('library.addedAll', { count: added.added })}{' '}
            {added.left > 0 && t('library.notAdded', { count: added.left })}
          </Toast>
        )}

        {turntable.state.result && (
          <Toast onDismiss={turntable.actions.dismiss} autoDismiss>
            {t('import.turntable.copied', { count: turntable.state.result.written })}{' '}
            {turntable.state.result.left > 0 &&
              t('import.turntable.left', { count: turntable.state.result.left })}
          </Toast>
        )}
        {turntable.state.error && (
          <Toast tone="error" onDismiss={turntable.actions.dismiss}>
            {t('import.turntable.failed')} {errorMessage(t, turntable.state.error)}
          </Toast>
        )}

        {(ready.length > 0 || unsent.length > 0 || filledSlots.length > 0) && (
          <div className="mt-auto flex flex-col items-end gap-3 pt-3">
            {filledSlots.length > 0 && onPutOnPads && (
              <Button
                variant="primary"
                icon={<Grid3x3 size={16} aria-hidden />}
                onClick={() => onPutOnPads(filledSlots)}
              >
                {t('import.putOnPads')}
              </Button>
            )}
            {ready.length > 0 && (
              <div className="flex flex-col items-end gap-1">
                {slots ? (
                  <>
                    <Button
                      variant="primary"
                      icon={
                        placing ? <DiscIcon turning muted /> : <ListPlus size={16} aria-hidden />
                      }
                      disabled={placing || free.length === 0}
                      aria-describedby={free.length === 0 ? placeHintId : undefined}
                      onClick={() => void placeAll()}
                    >
                      {t('import.addToSlots', { count: ready.length })}
                    </Button>
                    {free.length === 0 && (
                      <p id={placeHintId} className="text-xs text-muted-foreground">
                        {t('import.noFreeSlots')}
                      </p>
                    )}
                  </>
                ) : (
                  <p className="text-xs text-muted-foreground">{t('import.noCard')}</p>
                )}
              </div>
            )}
            {unsent.length > 0 && (
              <div className="flex flex-col items-end gap-1">
                {turntable.state.card === 'closed' ? (
                  <Button aria-describedby={turntableHintId} onClick={turntable.actions.openCard}>
                    {t('import.turntable.openCard')}
                  </Button>
                ) : (
                  <Button
                    icon={
                      turntable.state.busy ? (
                        <DiscIcon turning muted />
                      ) : (
                        <Disc3 size={16} aria-hidden />
                      )
                    }
                    disabled={turntable.state.busy || turntable.state.card === 'read-only'}
                    aria-describedby={turntableHintId}
                    onClick={() => void sendToTurntable()}
                  >
                    {t('import.turntable.copy', { count: unsent.length })}
                  </Button>
                )}
                <p
                  id={turntableHintId}
                  className="max-w-xs text-right text-xs text-muted-foreground"
                >
                  {t(`import.turntable.hint.${turntable.state.card}`)}
                </p>
              </div>
            )}
          </div>
        )}
      </div>
    </section>
  )
}

function ItemStatus({
  status,
  copied,
}: {
  status: ImportState['items'][number]['status']
  copied?: boolean
}) {
  const { t } = useTranslation()
  if (status === 'done') {
    return (
      <Badge tone={copied ? 'accent' : 'info'} className="shrink-0">
        <CheckCircle2 size={12} aria-hidden />
        {t(copied ? 'import.status.copied' : 'import.status.done')}
      </Badge>
    )
  }
  if (status === 'duplicate') {
    return (
      <Badge tone="muted" className="shrink-0">
        <Copy size={12} aria-hidden />
        {t('import.status.duplicate')}
      </Badge>
    )
  }
  if (status === 'error') {
    return (
      <Badge tone="error" className="shrink-0">
        <CircleAlert size={12} aria-hidden />
        {t('import.status.error')}
      </Badge>
    )
  }
  return (
    <span className="flex shrink-0 items-center gap-1 text-xs text-muted-foreground">
      <DiscIcon size={12} turning={status !== 'queued'} muted={status === 'queued'} />
      {t(`import.status.${status}`)}
    </span>
  )
}
