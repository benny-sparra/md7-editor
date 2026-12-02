/** Drag in or pick audio files; each is converted to an MD-7 WAV and kept in the library (§5.2). */
import { CheckCircle2, CircleAlert, Loader2, Upload } from 'lucide-react'
import { useId, useState, type DragEvent } from 'react'
import { useTranslation } from 'react-i18next'

import type { ImportActions, ImportState } from '@/hooks/use-import'
import { cn } from '@/lib/utils'
import { errorMessage } from '@/components/messages'
import { Button, Panel } from '@/components/ui/controls'

const OPTIONS = ['keep44100', 'mono', 'normalise', 'trimSilence', 'convertPlayable'] as const
type Option = (typeof OPTIONS)[number]

const ACCEPT = 'audio/*,.wav,.wave,.aif,.aiff,.mp3,.flac,.ogg'

interface ImportPanelProps {
  state: ImportState
  actions: ImportActions
  /** Called before the first files are added, so the workspace can ask to persist. */
  onFirstImport: () => void
}

export function ImportPanel({ state, actions, onFirstImport }: ImportPanelProps) {
  const { t } = useTranslation()
  const inputId = useId()
  const headingId = useId()
  const [over, setOver] = useState(false)
  const [options, setOptions] = useState<Record<Option, boolean>>({
    keep44100: false,
    mono: false,
    normalise: false,
    trimSilence: false,
    convertPlayable: false,
  })

  const add = (files: FileList | null) => {
    if (!files || files.length === 0) return
    onFirstImport()
    actions.add(files, options)
  }

  const onDrop = (event: DragEvent) => {
    event.preventDefault()
    setOver(false)
    add(event.dataTransfer.files)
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
          'flex flex-col items-center gap-2 border border-dashed p-4 text-center text-sm',
          over ? 'border-accent bg-background' : 'border-border',
        )}
      >
        <Upload size={20} aria-hidden />
        <p>{t('import.drop')}</p>
        <label
          htmlFor={inputId}
          className="cursor-pointer border border-border bg-background px-3 py-1.5 text-surface-foreground hover:border-accent has-focus-visible:outline-2 has-focus-visible:outline-accent"
        >
          {t('import.choose')}
          <input
            id={inputId}
            type="file"
            multiple
            accept={ACCEPT}
            className="sr-only"
            onChange={(event) => {
              add(event.target.files)
              event.target.value = ''
            }}
          />
        </label>
      </div>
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
            <label htmlFor={`${headingId}-progress`}>
              {t('import.progress', { finished, total })}
            </label>
            {!state.busy && (
              <Button variant="quiet" onClick={actions.clearFinished}>
                {t('import.clearFinished')}
              </Button>
            )}
          </div>
          <progress
            id={`${headingId}-progress`}
            max={total}
            value={finished}
            className="h-1 w-full accent-accent"
          />
          <ul aria-label={t('import.queue')} className="mt-2 flex flex-col gap-1 text-sm">
            {state.items.map((item) => (
              <li key={item.id} className="flex items-start gap-2">
                {item.status === 'done' ? (
                  <CheckCircle2 size={14} className="mt-0.5 shrink-0 text-accent" aria-hidden />
                ) : item.status === 'error' ? (
                  <CircleAlert size={14} className="mt-0.5 shrink-0 text-red-400" aria-hidden />
                ) : (
                  <Loader2 size={14} className="mt-0.5 shrink-0 animate-spin" aria-hidden />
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
