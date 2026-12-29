/**
 * Record a microphone or an audio interface (docs/plan/recording.md): choose the input, watch its
 * level, record and stop. The finished take is saved through `save`, the import's own route, and
 * handed to `onSaved`. Mounted only while open, so closing it lets the input go. A take that isn't
 * safe yet is never dropped without asking, here or when the tab closes.
 */
import { Circle, Download, Mic, RotateCcw, Square } from 'lucide-react'
import { useCallback, useEffect, useId, useRef, useState, useSyncExternalStore } from 'react'
import { useTranslation } from 'react-i18next'

import type { ImportResult } from '@/hooks/use-import'
import { useDevice } from '@/lib/device/device-provider'
import { downloadFile } from '@/lib/device/download'
import type { DeviceErrorCode } from '@/lib/device/errors'
import { browserInputs } from '@/lib/record/browser-inputs'
import { METER_FLOOR_DB } from '@/lib/record/level'
import {
  CHANNEL_CHOICES,
  Recorder,
  type ChannelChoice,
  type FinishedTake,
} from '@/lib/record/recorder'
import { MAX_TAKE_SECONDS, nextTakeName } from '@/lib/record/take'
import { cn } from '@/lib/utils'
import type { LibrarySample } from '@/lib/workspace/types'
import { errorMessage } from '@/components/messages'
import { ConfirmDialog } from '@/components/ui/confirm-dialog'
import { Button, inputClass, labelClass, Notice } from '@/components/ui/controls'
import { Dialog } from '@/components/ui/dialog'

/** A take now in the Library, and what ended it. */
export interface RecordedTake {
  sample: LibrarySample
  ended: FinishedTake['ended']
}

interface RecordDialogProps {
  /** Puts the take's WAV in the Library. */
  save: (file: File) => Promise<ImportResult>
  onSaved: (take: RecordedTake) => void
  onClose: () => void
}

const INPUT_KEY = 'md7.record.input'

function readInput(): string | null {
  try {
    return globalThis.localStorage?.getItem(INPUT_KEY) ?? null
  } catch {
    return null
  }
}

function writeInput(id: string) {
  try {
    globalThis.localStorage?.setItem(INPUT_KEY, id)
  } catch {
    // Without storage the default input is offered first next time.
  }
}

/** Seconds as minutes and seconds, such as 1:05. */
const clock = (seconds: number) =>
  `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`

export function RecordDialog({ save, onSaved, onClose }: RecordDialogProps) {
  const { t } = useTranslation()
  const { library } = useDevice()
  const id = useId()
  const button = useRef<HTMLButtonElement>(null)

  // The finished take, kept until it's in the Library.
  const [take, setTake] = useState<FinishedTake | null>(null)
  const [saveError, setSaveError] = useState<DeviceErrorCode | null>(null)
  const [downloaded, setDownloaded] = useState(false)
  const [typedName, setTypedName] = useState<string | null>(null)
  const [freeName, setFreeName] = useState(() => t('record.takeName', { number: 1 }))
  const [confirming, setConfirming] = useState(false)
  // Counts the times the browser closed the dialog on a take, each of which brings up a new one.
  const [round, setRound] = useState(0)
  // Whether the browser has said if it already allows the microphone.
  const [checked, setChecked] = useState(false)

  const name = typedName?.trim() || freeName
  const store = async (finished: FinishedTake) => {
    setTake(finished)
    setSaveError(null)
    const wav = finished.wav as Uint8Array<ArrayBuffer>
    const result = await save(new File([wav], `${name}.wav`, { type: 'audio/wav' }))
    if ('sample' in result) onSaved({ sample: result.sample, ended: finished.ended })
    else setSaveError(result.error)
  }
  // The recorder outlives a render, so it calls whichever `store` is newest.
  const latestStore = useRef(store)
  latestStore.current = store
  const [recorder] = useState(
    () => new Recorder(browserInputs, (finished) => void latestStore.current(finished)),
  )
  const state = useSyncExternalStore(recorder.subscribe, recorder.getState)
  const { status, error } = state
  const taking = status === 'recording' || status === 'stopping'
  const saving = take !== null && saveError === null
  const atRisk = taking || (take !== null && !downloaded)

  // An input already allowed comes on at once. Otherwise the dialog says what's coming first.
  useEffect(() => {
    let live = true
    void browserInputs.permission().then((permission) => {
      if (!live) return
      setChecked(true)
      if (permission === 'granted') void recorder.open(readInput())
      else if (permission === 'denied') recorder.refuse('blocked')
    })
    return () => {
      live = false
      recorder.close()
    }
  }, [recorder])

  useEffect(() => {
    let live = true
    library
      .list()
      .then((samples) => {
        const names = samples.map((sample) => sample.name)
        if (live) setFreeName(nextTakeName(names, (number) => t('record.takeName', { number })))
      })
      // The Library says so itself when it can't be read; the take only gets a plainer name.
      .catch(() => undefined)
    return () => {
      live = false
    }
  }, [library, t])

  // Focus goes back to the control that opened this. The dialog does that by itself, but not when
  // the question over it closes along with it.
  const [opener] = useState(() => document.activeElement)
  useEffect(
    () => () => {
      if (opener instanceof HTMLElement) opener.focus()
    },
    [opener],
  )

  // The browser asks before the tab closes or reloads.
  useEffect(() => {
    if (!atRisk) return
    const ask = (event: BeforeUnloadEvent) => event.preventDefault()
    window.addEventListener('beforeunload', ask)
    return () => window.removeEventListener('beforeunload', ask)
  }, [atRisk])

  const press = () => {
    if (saving || status === 'opening' || status === 'stopping') return
    if (take) void store(take)
    else if (status === 'recording') void recorder.stop()
    else if (status === 'ready') recorder.start()
    else void recorder.open(readInput())
  }

  const action = saving
    ? { label: t('record.saving'), icon: <Download size={16} aria-hidden /> }
    : take || error
      ? { label: t('record.tryAgain'), icon: <RotateCcw size={16} aria-hidden /> }
      : taking
        ? { label: t('record.stop'), icon: <Square size={16} fill="currentColor" aria-hidden /> }
        : status === 'ready'
          ? { label: t('record.start'), icon: <Circle size={16} fill="currentColor" aria-hidden /> }
          : { label: t('record.turnOn'), icon: <Mic size={16} aria-hidden /> }

  const locked = taking || take !== null
  // Once inputs are known they stay open to choose from, through a change (which would lose the
  // list's focus) and after one fails.
  const lockedReason = locked
    ? t('record.lockedWhileRecording')
    : state.inputs.length === 0
      ? t('record.lockedUntilOn')
      : null
  const mono = state.inputChannels === 1
  const channelReason = lockedReason ?? (mono ? t('record.lockedMono') : null)
  const levels =
    mono || state.channels !== 'both'
      ? [t('record.level')]
      : [t('record.levelLeft'), t('record.levelRight')]

  return (
    <Dialog
      key={round}
      title={t('record.title')}
      tone="signal"
      initialFocus={button}
      dismissible={!saving}
      onDismiss={() => (atRisk ? setConfirming(true) : onClose())}
      onClose={() => {
        if (!atRisk) return onClose()
        // Escape pressed again and again closes a dialog whatever it says, so it comes straight back.
        setConfirming(false)
        setRound((count) => count + 1)
      }}
      className="w-[min(32rem,calc(100vw-1rem))]"
      footer={
        <div className="flex justify-end border-t border-border px-4 py-3">
          <Button
            ref={button}
            variant="primary"
            face="display"
            icon={action.icon}
            className="min-w-44 justify-center aria-disabled:cursor-not-allowed aria-disabled:opacity-60"
            // Not `disabled`, which would drop the focus it is about to need again.
            aria-disabled={saving || status === 'opening' || status === 'stopping' || undefined}
            onClick={press}
          >
            {action.label}
          </Button>
        </div>
      }
    >
      <div className="flex flex-col gap-4 p-4">
        <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_auto]">
          <label className={cn(labelClass, 'min-w-0')}>
            {t('record.input')}
            <select
              className={inputClass}
              value={state.inputId ?? ''}
              disabled={lockedReason !== null}
              title={lockedReason ?? undefined}
              aria-describedby={lockedReason ? `${id}-input` : undefined}
              onChange={(event) => {
                writeInput(event.target.value)
                void recorder.open(event.target.value)
              }}
            >
              {state.inputs.length === 0 && <option value="">{t('record.inputOff')}</option>}
              {state.inputs.map((input, index) => (
                <option key={input.id} value={input.id}>
                  {input.label || t('record.unnamedInput', { number: index + 1 })}
                </option>
              ))}
            </select>
          </label>
          <span id={`${id}-input`} hidden>
            {lockedReason}
          </span>
          <label className={labelClass}>
            {t('record.channels')}
            <select
              className={inputClass}
              value={mono ? 'mono' : state.channels}
              disabled={channelReason !== null}
              title={channelReason ?? undefined}
              aria-describedby={channelReason ? `${id}-channels` : undefined}
              onChange={(event) => recorder.setChannels(event.target.value as ChannelChoice)}
            >
              {mono && <option value="mono">{t('record.channel.mono')}</option>}
              {CHANNEL_CHOICES.map((choice) => (
                <option key={choice} value={choice}>
                  {t(`record.channel.${choice}`)}
                </option>
              ))}
            </select>
          </label>
          <span id={`${id}-channels`} hidden>
            {channelReason}
          </span>
        </div>

        <div>
          <LevelMeter recorder={recorder} labels={levels} clipped={state.clipped} />
          <p role="status" className="mt-1 min-h-15 text-sm font-medium text-error sm:min-h-10">
            {state.clipped && t(locked ? 'record.clippedTake' : 'record.clipping')}
          </p>
        </div>

        <div className="flex flex-wrap items-end justify-between gap-3">
          <label className={cn(labelClass, 'min-w-40 flex-1')}>
            {t('record.name')}
            <input
              type="text"
              className={inputClass}
              maxLength={60}
              autoComplete="off"
              value={typedName ?? freeName}
              readOnly={saving}
              onChange={(event) => setTypedName(event.target.value)}
            />
          </label>
          <p
            role="timer"
            aria-label={t('record.elapsedLabel')}
            className="flex items-center gap-2 font-mono text-sm text-muted-foreground"
          >
            <Circle
              size={12}
              fill="currentColor"
              aria-hidden
              className={cn('text-error', !taking && 'invisible')}
            />
            <span className="text-2xl text-heading">{clock(state.seconds)}</span>
            {t('record.limit', { limit: clock(MAX_TAKE_SECONDS) })}
          </p>
        </div>

        {/* Keeps its height, so nothing moves as the messages change. */}
        <div className="min-h-40 text-sm min-[24rem]:min-h-30 sm:min-h-24">
          {saveError ? (
            <Notice tone="error" role="alert">
              <div className="flex flex-wrap items-center gap-2 sm:flex-nowrap">
                <p className="min-w-0">
                  {t('record.notSaved')} {errorMessage(t, saveError)}
                </p>
                <Button
                  icon={<Download size={14} aria-hidden />}
                  onClick={() => {
                    if (!take) return
                    downloadFile(take.wav, `${name}.wav`, 'audio/wav')
                    setDownloaded(true)
                  }}
                >
                  {t('record.download')}
                </Button>
              </div>
            </Notice>
          ) : error ? (
            <Notice tone="error" role="alert">
              {t(`record.error.${error}`)}
            </Notice>
          ) : (
            <p role="status" className="text-muted-foreground">
              {saving
                ? t('record.savingHint')
                : taking
                  ? t('record.recordingHint')
                  : status === 'ready'
                    ? t('record.readyHint')
                    : status === 'opening'
                      ? t('record.openingHint')
                      : checked && t('record.askHint')}
            </p>
          )}
        </div>
      </div>
      <ConfirmDialog
        open={confirming}
        title={t('record.discardTitle')}
        confirmLabel={t('record.discard')}
        closeLabel={t('record.discardKeep')}
        onCancel={() => setConfirming(false)}
        onConfirm={onClose}
      >
        {t(taking ? 'record.discardRecording' : 'record.discardUnsaved')}
      </ConfirmDialog>
    </Dialog>
  )
}

const SCALE = [-48, -36, -24, -12, 0]
/** How far along the meter a level is, from 0 to 1. */
const along = (db: number) => 1 - db / METER_FLOOR_DB
/** How often the reading given to assistive technology changes: often enough, without a flood. */
const READING_MS = 250

/**
 * The input's level, a bar per channel. It draws the bars itself each frame rather than holding
 * state. It moves with reduced motion too: the movement is the reading.
 */
function LevelMeter({
  recorder,
  labels,
  clipped,
}: {
  recorder: Recorder
  labels: string[]
  clipped: boolean
}) {
  const { t, i18n } = useTranslation()
  const row = useRef<HTMLDivElement>(null)
  const reading = useCallback(
    (db: number) =>
      t('record.levelValue', { level: new Intl.NumberFormat(i18n.language).format(db) }),
    [t, i18n.language],
  )

  useEffect(() => {
    let frame = 0
    let readAt = 0
    const draw = (now: number) => {
      const levels = recorder.levels()
      const read = now - readAt >= READING_MS
      if (read) readAt = now
      Array.from(row.current?.children ?? []).forEach((bar, index) => {
        const db = levels[index] ?? METER_FLOOR_DB
        ;(bar.firstElementChild as HTMLElement).style.transform = `scaleX(${along(db)})`
        if (!read) return
        const whole = Math.round(db)
        bar.setAttribute('aria-valuenow', String(whole))
        bar.setAttribute('aria-valuetext', reading(whole))
      })
      frame = requestAnimationFrame(draw)
    }
    frame = requestAnimationFrame(draw)
    return () => cancelAnimationFrame(frame)
  }, [recorder, reading])

  return (
    <div>
      <div ref={row} className="flex h-8 flex-col gap-1">
        {labels.map((label) => (
          <div
            key={label}
            role="meter"
            aria-label={label}
            aria-valuemin={METER_FLOOR_DB}
            aria-valuemax={0}
            aria-valuenow={METER_FLOOR_DB}
            aria-valuetext={reading(METER_FLOOR_DB)}
            className="min-h-0 flex-1 overflow-hidden rounded-xs border border-field-edge bg-well"
          >
            <div
              className={cn('size-full origin-left', clipped ? 'bg-error' : 'bg-info')}
              style={{ transform: 'scaleX(0)' }}
            />
          </div>
        ))}
      </div>
      <div aria-hidden className="relative mt-1 h-4 font-mono text-[11px] text-muted-foreground">
        {SCALE.map((db) => (
          <span
            key={db}
            className={cn('absolute', db === 0 ? '-translate-x-full' : '-translate-x-1/2')}
            style={{ left: `${along(db) * 100}%` }}
          >
            {db}
          </span>
        ))}
      </div>
    </div>
  )
}
