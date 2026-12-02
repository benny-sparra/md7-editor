/**
 * Drag in or pick audio files, zips of them or whole folders; each file is converted to an MD-7 WAV
 * and kept in the library (§5.2).
 */
import { CheckCircle2, CircleAlert, FileAudio, FolderOpen, Upload } from 'lucide-react'
import { useId, useState, type DragEvent } from 'react'
import { useTranslation } from 'react-i18next'

import type { ImportActions, ImportState } from '@/hooks/use-import'
import { cn } from '@/lib/utils'
import { expandSources, type BundleSource } from '@/lib/workspace/sample-bundle'
import { errorMessage } from '@/components/messages'
import { Button, Notice, Panel } from '@/components/ui/controls'
import { DiscIcon, DiscProgress } from '@/components/ui/disc'

const OPTIONS = ['keep44100', 'mono', 'normalise', 'trimSilence', 'convertPlayable'] as const
type Option = (typeof OPTIONS)[number]

const ACCEPT = 'audio/*,.wav,.wave,.aif,.aiff,.mp3,.flac,.ogg,.zip,application/zip'

/** Chromium's folder picker; not in React's input attributes. */
const FOLDER_PICKER = { webkitdirectory: '' } as Record<string, string>

const pickButton =
  'button-secondary inline-flex cursor-pointer items-center gap-2 rounded-sm px-3 py-1.5 text-sm font-medium has-focus-visible:outline-2 has-focus-visible:outline-glow'

/** Every file under a dropped folder, read through the entry API. */
async function filesIn(entry: FileSystemEntry): Promise<File[]> {
  if (entry.isFile) {
    return new Promise((resolve) =>
      (entry as FileSystemFileEntry).file(
        (file) => resolve([file]),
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
  /** Called before the first files are added, so the workspace can ask to persist. */
  onFirstImport: () => void
}

export function ImportPanel({ state, actions, onFirstImport }: ImportPanelProps) {
  const { t } = useTranslation()
  const inputId = useId()
  const folderId = useId()
  const headingId = useId()
  const [left, setLeft] = useState<{ unreadable: string[]; skipped: number } | null>(null)
  const [over, setOver] = useState(false)
  const [options, setOptions] = useState<Record<Option, boolean>>({
    keep44100: false,
    mono: false,
    normalise: false,
    trimSilence: false,
    convertPlayable: false,
  })

  const add = async (sources: Iterable<BundleSource>) => {
    const { files, unreadable, skipped } = await expandSources(sources)
    setLeft(unreadable.length || skipped.length ? { unreadable, skipped: skipped.length } : null)
    if (files.length === 0) return
    onFirstImport()
    actions.add(files, options)
  }

  const onDrop = (event: DragEvent) => {
    event.preventDefault()
    setOver(false)
    void droppedFiles(event.dataTransfer).then(add)
  }

  const { finished, total } = state.progress

  return (
    <Panel title={t('import.title')} labelledBy={headingId}>
      <div
        onDragOver={(event) => {
          if (!event.dataTransfer.types.includes('Files')) return
          event.preventDefault()
          setOver(true)
        }}
        onDragLeave={() => setOver(false)}
        onDrop={onDrop}
        className={cn(
          'flex flex-col items-center gap-3 rounded-sm border-dashed well p-6 text-center text-sm',
          over && 'outline-2 outline-glow outline-dashed',
        )}
      >
        <Upload size={22} aria-hidden className="text-muted-foreground" />
        <p className="max-w-prose">{t('import.drop')}</p>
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
                void add([...(event.target.files ?? [])])
                event.target.value = ''
              }}
            />
          </label>
        </div>
      </div>
      {left && (
        <Notice tone="warning" role="status" className="mt-3">
          {left.unreadable.length > 0 && (
            <p>{t('import.unreadableZip', { names: left.unreadable.join(', ') })}</p>
          )}
          {left.skipped > 0 && <p>{t('import.skipped', { count: left.skipped })}</p>}
        </Notice>
      )}
      <fieldset className="mt-3 flex flex-col gap-1 text-sm">
        <legend className="mb-1 text-heading">{t('import.options')}</legend>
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
      </fieldset>
      {total > 0 && (
        <div className="mt-3">
          <div className="mb-1 flex items-center justify-between gap-2 text-sm">
            <span className="flex items-center gap-2">
              <span
                role="progressbar"
                aria-labelledby={`${headingId}-progress`}
                aria-valuemin={0}
                aria-valuemax={total}
                aria-valuenow={finished}
              >
                <DiscProgress size={20} value={finished / total} />
              </span>
              <span id={`${headingId}-progress`}>{t('import.progress', { finished, total })}</span>
            </span>
            {!state.busy && (
              <Button variant="quiet" onClick={actions.clearFinished}>
                {t('import.clearFinished')}
              </Button>
            )}
          </div>
          <ul aria-label={t('import.queue')} className="mt-2 flex flex-col gap-1 text-sm">
            {state.items.map((item) => (
              <li key={item.id} className="flex items-start gap-2">
                {item.status === 'done' ? (
                  <CheckCircle2 size={14} className="mt-0.5 shrink-0 text-accent" aria-hidden />
                ) : item.status === 'error' ? (
                  <CircleAlert size={14} className="mt-0.5 shrink-0 text-error" aria-hidden />
                ) : (
                  <DiscIcon size={14} turning className="mt-0.5" />
                )}
                <span className="min-w-0">
                  <span className="block truncate text-heading">{item.fileName}</span>
                  <span className="block text-xs text-muted-foreground">
                    {item.status === 'error' && item.error
                      ? errorMessage(t, item.error)
                      : item.status === 'done' && item.copied
                        ? t('import.status.copied')
                        : t(`import.status.${item.status}`)}
                  </span>
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </Panel>
  )
}
