/**
 * Drag in or pick audio files, zips of them or whole folders; each file is converted to an MD-7 WAV
 * and kept in the library (§5.2). It opens in a drawer at the head of the sample list: a drop zone
 * and the options for the next files on the left, and a tray on the right that shows how each file
 * went, puts the new samples in free slots and copies them to the card for the Turntable. A drop
 * anywhere on the Samples screen lands here, by way of `incoming`.
 */
import {
  AudioWaveform,
  CheckCircle2,
  CircleAlert,
  Copy,
  Disc3,
  FileAudio,
  FolderOpen,
  Grid3x3,
  ListPlus,
} from 'lucide-react'
import { useEffect, useId, useRef, useState } from 'react'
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
import { withPath } from './dropped-files'
import { TagsPopover } from './tags-popover'

const OPTIONS = ['keep44100', 'mono', 'normalise', 'trimSilence', 'convertPlayable'] as const
type Option = (typeof OPTIONS)[number]

const STEPS = [
  { key: 'add', icon: FileAudio },
  { key: 'check', icon: AudioWaveform },
  { key: 'place', icon: ListPlus },
] as const

const ACCEPT = `${AUDIO_ACCEPT},.zip,application/zip`

/** Chromium's folder picker; not in React's input attributes. */
const FOLDER_PICKER = { webkitdirectory: '' } as Record<string, string>

const pickButton =
  'button-secondary inline-flex cursor-pointer items-center gap-2 rounded-sm px-3 py-1.5 text-sm font-medium has-focus-visible:outline-2 has-focus-visible:outline-glow'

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
  /** Files dropped on the screen, to add once each: a new key is a new drop. */
  incoming?: { key: number; sources: BundleSource[] } | null
  /** Whether files are being dragged over the screen, which the drop zone shows. */
  over?: boolean
  /** Called once files have gone into the queue. */
  onAdded?: () => void
  /** Puts each new sample in a free slot as soon as the queue finishes, as on the Pads screen. */
  autoSlot?: boolean
  /** Samples the Set already has in a slot, which aren't offered a second one. */
  inSet?: ReadonlySet<string>
}

export function ImportPanel({
  state,
  actions,
  slots,
  slotActions,
  onPutOnPads,
  onFirstImport,
  turntable,
  incoming = null,
  over = false,
  onAdded,
  autoSlot = false,
  inSet,
}: ImportPanelProps) {
  const { t } = useTranslation()
  const inputId = useId()
  const folderId = useId()
  const headingId = useId()
  const placeHintId = useId()
  const tagHintId = useId()
  const turntableHintId = useId()
  const [left, setLeft] = useState<{ unreadable: string[]; skipped: number } | null>(null)
  // The last drop added, so a render doesn't add it again.
  const taken = useRef<number | null>(null)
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
  // Set at once, so a second render before `placing` lands doesn't place the same batch again.
  const placingNow = useRef(false)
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
    onAdded?.()
  }

  useEffect(() => {
    if (!incoming || taken.current === incoming.key) return
    taken.current = incoming.key
    void add(incoming.sources)
  })

  const { finished, total } = state.progress

  const free = slots?.filter((row) => !row.record).map((row) => row.slot) ?? []
  // Each sample once: a file imported twice in one tray is still one sample.
  const ready = [
    ...new Set(
      state.items.flatMap((item) =>
        (item.status === 'done' || item.status === 'duplicate') &&
        item.sample &&
        !placed.has(item.sample.id) &&
        !inSet?.has(item.sample.id)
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
    placingNow.current = true
    setPlacing(true)
    const queue = [...free]
    const done = new Set(placed)
    const used: number[] = []
    await slotActions.asOneStep(async () => {
      for (const id of ready) {
        const slot = queue.shift()
        if (slot === undefined) break
        if (await slotActions.assignSample(slot, id)) {
          done.add(id)
          used.push(slot)
        }
      }
    })
    setPlaced(done)
    setFilledSlots((current) => [...current, ...used])
    setAdded({ added: used.length, left: ready.length - used.length })
    setPlacing(false)
    placingNow.current = false
  }

  // On Pads, each batch goes into free slots once the queue has finished with it.
  useEffect(() => {
    if (!autoSlot || state.busy || placingNow.current || ready.length === 0) return
    if (!slots || free.length === 0) return
    void placeAll()
  })

  return (
    <section
      aria-labelledby={headingId}
      className="grid gap-4 md:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]"
    >
      <h3 id={headingId} className="sr-only">
        {t('import.title')}
      </h3>
      <div className="flex flex-col gap-3">
        {/* The screen takes the drop; this is where it shows. */}
        <div
          className={cn(
            'flex min-h-48 flex-col items-center justify-center gap-3 rounded-sm border-dashed well p-6 text-center text-sm',
            over && 'outline-2 outline-glow outline-dashed',
          )}
        >
          <DiscIcon
            size={56}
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
        {/* For the next files added. */}
        <div className="grid gap-4 sm:grid-cols-2">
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
          </fieldset>
        </div>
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
            {/* Styled as Home's getting-started steps. */}
            <ol className="mt-4 flex flex-col gap-4">
              {STEPS.map(({ key, icon: Icon }, index) => (
                <li key={key} className="flex flex-col gap-1 border-t border-border-strong pt-3">
                  <span className="flex items-center gap-2 font-display text-sm font-bold tracking-[0.06em] text-heading uppercase">
                    <span aria-hidden className="text-accent tabular-nums">
                      {String(index + 1).padStart(2, '0')}
                    </span>
                    <Icon size={16} aria-hidden className="text-glow" />
                    {t(`import.trayStepTitle.${key}`)}
                  </span>
                  <span>
                    {t(
                      key === 'place' && autoSlot
                        ? 'import.trayStep.placeAuto'
                        : `import.trayStep.${key}`,
                    )}
                  </span>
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
