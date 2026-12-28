/**
 * The MD-7's own values over USB, read, changed and followed live (docs/plan/sysex-sync.md §6):
 * the Settings screen, and the panels of the Sound design window. What the firmware has no
 * parameter for is shown disabled.
 */
import { Crosshair, RotateCw } from 'lucide-react'
import { useEffect, useId, useState } from 'react'
import type { TFunction } from 'i18next'
import { useTranslation } from 'react-i18next'

import type { MonitorActions, MonitorState } from '@/hooks/use-monitor'
import { useParams } from '@/hooks/use-params'
import {
  PAGE_MIDI,
  PAGE_SETTINGS,
  PAGE_VOLUMES,
  SETTINGS_PARAMS,
  SOUND_PARAMS,
  isToggle,
} from '@/lib/params/definitions'
import type { ParamDef } from '@/lib/params/types'
import { errorMessage, paramProblem, paramValue, tKey } from '@/components/messages'
import { FirmwareNote, FirmwareUpdateLink } from '@/components/gated/firmware-note'
import { GatedControl } from '@/components/gated/gated-screen'
import { ConnectMidiButton } from '@/components/shell/md7-link'
import { ConfirmDialog } from '@/components/ui/confirm-dialog'
import { Button, Notice, Panel, inputClass } from '@/components/ui/controls'
import { cn } from '@/lib/utils'
import { Knob } from '@/components/ui/knob'
import { LampButton } from '@/components/ui/lamp-button'
import { InfoTip } from '@/components/ui/info-tip'
import { EnvelopeGraph } from '@/components/patches/envelope-graph'
import { junoEnvelopeAt, junoEnvelopePath, junoEnvelopePoints } from '@/lib/patches/juno-view'

type Group = 'sound' | 'settings'

const PARAMS = { sound: SOUND_PARAMS, settings: SETTINGS_PARAMS }
const SETTINGS_PAGES = [PAGE_SETTINGS, PAGE_MIDI, PAGE_VOLUMES]

interface Section {
  key: string
  ids: readonly string[]
  /** A parameter chosen from a short list, shown as a segmented control in the panel's header. */
  header?: string
}

/**
 * The panels each screen is split into, by parameter id, in rows: panels in one row sit side by
 * side on a wide screen, in the widths `COLUMNS` gives. Every parameter belongs to one panel but
 * the patch, which the Synth screen's own list is for.
 */
const LAYOUT: Record<Group, Section[][]> = {
  sound: [
    [
      {
        key: 'filter',
        ids: ['filterCutoff', 'filterResonance', 'filterEnv', 'keyTracking'],
        header: 'filterType',
      },
    ],
    [{ key: 'envelope', ids: ['attack', 'decay', 'sustain', 'release'] }],
    [{ key: 'performance', ids: ['bend', 'mod', 'vibrato', 'arpBpm'], header: 'octave' }],
  ],
  settings: [
    [
      {
        key: 'audio',
        ids: ['usbAudio', 'dualOut', 'micGain', 'speakerVolume', 'headphoneVolume', 'usbVolume'],
      },
      { key: 'hardware', ids: ['ledBrightness'] },
    ],
    [
      { key: 'midi', ids: ['bluetoothMidi', 'usbMidi', 'midiChannel'] },
      { key: 'discs', ids: ['m0Control', 'm0Feature', 'm1Control', 'm1Feature'] },
    ],
  ],
}

/** The grid of each row of `LAYOUT`, on a wide screen. */
const COLUMNS: Record<Group, string[]> = {
  // One above the other, in a narrow window.
  sound: ['', '', ''],
  settings: [
    'lg:grid-cols-[minmax(0,3fr)_minmax(0,1fr)]',
    'lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]',
  ],
}

/** Whether a parameter is chosen from a list (a dropdown) and not turned as a knob. */
const isChoice = (def: ParamDef) => !isToggle(def) && Boolean(def.options)

/**
 * A label's short form for the Sound design window, with the name assistive technology hears: the
 * whole label, led by the short form where that isn't part of it, so what's seen can be spoken.
 */
function shortLabel(t: TFunction, key: string): { text: string; name: string | undefined } {
  const full = tKey(t, key)
  const text = tKey(t, `short.${key}`, { defaultValue: full })
  if (text === full) return { text, name: undefined }
  const within = full.toLowerCase().includes(text.toLowerCase())
  return { text, name: within ? full : `${text}, ${full}` }
}

/** Names for the values of a parameter chosen from a list, or `null` for one turned as a knob. */
function useChoices(def: ParamDef): [number, string][] | null {
  const { t, i18n } = useTranslation()
  const values = () => Array.from({ length: def.max - def.min + 1 }, (_, i) => def.min + i)
  if (def.options) return values().map((v) => [v, tKey(t, def.options![v - def.min])])
  if (def.id === 'octave') {
    return values().map((v) => [v, paramValue(t, def.format(v), i18n.language)])
  }
  return null
}

/** A short list as one row of radio buttons: the arrow keys move between them. */
function Segmented({
  def,
  value,
  describedBy,
  onChange,
}: {
  def: ParamDef
  value: number | undefined
  describedBy: string | undefined
  onChange: (value: number) => void
}) {
  const { t } = useTranslation()
  const name = useId()
  const choices = useChoices(def) ?? []
  return (
    <fieldset
      disabled={value === undefined}
      aria-describedby={describedBy}
      className="flex overflow-hidden rounded-sm border border-field-edge text-xs"
    >
      <legend className="sr-only">{tKey(t, def.labelKey)}</legend>
      {choices.map(([v, label]) => {
        const short = def.options && shortLabel(t, def.options[v - def.min])
        return (
          <label
            key={v}
            title={short?.name && label}
            className={cn(
              'flex cursor-pointer items-center border-r border-field-edge px-1.5 py-1 text-center last:border-r-0 has-focus-visible:outline-2 has-focus-visible:-outline-offset-2 has-focus-visible:outline-glow has-disabled:cursor-not-allowed has-disabled:opacity-60',
              value === v ? 'machined-accent text-on-accent' : 'text-muted-foreground',
            )}
          >
            <input
              type="radio"
              name={name}
              className="sr-only"
              aria-label={short?.name}
              checked={value === v}
              onChange={() => onChange(v)}
            />
            {short?.text ?? label}
          </label>
        )
      })}
    </fieldset>
  )
}

function ParamControl({
  def,
  value,
  describedBy,
  locked,
  lockable,
  compact = false,
  onChange,
}: {
  def: ParamDef
  /** `undefined` while the MD-7 hasn't said, which disables the control. */
  value: number | undefined
  describedBy: string | undefined
  /** Why the MD-7 won't take a change just now, which disables the control. */
  locked?: string
  /** The control can be locked at times: room is kept for the icon that says why. */
  lockable?: boolean
  /** Sized for a narrow window. */
  compact?: boolean
  onChange: (value: number) => void
}) {
  const { t, i18n } = useTranslation()
  const id = useId()
  const choices = useChoices(def)
  const short = compact ? shortLabel(t, def.labelKey) : undefined
  const text =
    value === undefined ? t('live.unknown') : paramValue(t, def.format(value), i18n.language)
  const lockedId = `${id}-locked`
  const disabled = value === undefined || locked !== undefined
  const described =
    [describedBy, locked ? lockedId : undefined].filter(Boolean).join(' ') || undefined
  // The reason sits behind an info icon. The icon's room is kept while it is hidden, so the
  // control doesn't move when it appears, and the reason also describes the control.
  const lockedNote = lockable ? (
    <>
      {locked && (
        <p id={lockedId} className="sr-only">
          {locked}
        </p>
      )}
      <InfoTip
        hover
        label={t('live.lockedInfo')}
        className={cn('shrink-0', !locked && 'invisible')}
      >
        {locked}
      </InfoTip>
    </>
  ) : null

  if (isToggle(def)) {
    return (
      <div className="flex items-center gap-1">
        <LampButton
          label={tKey(t, def.labelKey)}
          on={value === undefined ? undefined : value === 1}
          disabled={locked === undefined ? undefined : true}
          aria-describedby={described}
          onToggle={(on) => onChange(on ? 1 : 0)}
        />
        {lockedNote}
      </div>
    )
  }

  if (choices) {
    return (
      <div className="flex min-w-48 flex-1 flex-col gap-2 text-sm">
        <label htmlFor={id} className="text-heading">
          {tKey(t, def.labelKey)}
        </label>
        <select
          id={id}
          className={inputClass}
          disabled={disabled}
          aria-describedby={described}
          value={value ?? ''}
          onChange={(event) => onChange(Number(event.target.value))}
        >
          {disabled && <option value="">{text}</option>}
          {choices.map(([v, name]) => (
            <option key={v} value={v}>
              {name}
            </option>
          ))}
        </select>
        {lockedNote}
      </div>
    )
  }

  return (
    <div
      className={cn(
        'flex flex-col items-center text-center',
        compact ? 'w-full min-w-0 gap-1 text-xs' : 'w-24 gap-2 text-sm',
      )}
    >
      {/* Room for two lines, so knobs side by side line up whichever labels wrap. Short labels
          don't. */}
      <label
        htmlFor={id}
        title={short?.name && tKey(t, def.labelKey)}
        className={cn('flex items-end text-heading', !compact && 'min-h-10')}
      >
        {short?.text ?? tKey(t, def.labelKey)}
      </label>
      <Knob
        id={id}
        size={compact ? 48 : 64}
        disabled={disabled}
        aria-label={short?.name}
        aria-describedby={described}
        aria-valuetext={text}
        min={def.min}
        max={def.max}
        value={value ?? def.default}
        onValueChange={onChange}
      />
      <div className={cn('flex items-center gap-1', compact ? 'h-4' : 'min-h-6')}>
        <output
          htmlFor={id}
          className={cn('font-mono text-chrome-ink', compact ? 'text-xs' : 'text-sm')}
        >
          {text}
        </output>
        {def.id === 'bend' && (
          // Pitch bend has no spring here: it stays until it is set back.
          <Button
            size="icon"
            disabled={!value}
            aria-label={t('live.centre')}
            title={t('live.centre')}
            onClick={() => onChange(0)}
          >
            <Crosshair size={14} aria-hidden />
          </Button>
        )}
      </div>
      {lockedNote}
    </div>
  )
}

/** The Settings screen. */
export function ParamsScreen({
  monitor,
}: {
  monitor: { state: MonitorState; actions: MonitorActions }
}) {
  const { t } = useTranslation()
  const live = useParams(SETTINGS_PAGES, monitor.state)
  return (
    <div className="flex flex-col gap-4">
      <h2 className="sr-only">{t('live.settings.title')}</h2>
      <ParamPanels group="settings" live={live} monitor={monitor} />
    </div>
  )
}

/** A group's panels, with any message about them floating over the top. */
export function ParamPanels({
  group,
  live,
  monitor,
}: {
  group: Group
  live: ReturnType<typeof useParams>
  monitor: { state: MonitorState; actions: MonitorActions }
}) {
  const { t, i18n } = useTranslation()
  const id = useId()
  const statusId = `${id}-status`
  const params = PARAMS[group]
  const { status, error, olderPages, values, problem, set, retry } = live
  const [asking, setAsking] = useState<'usbAudio' | 'usbMidi' | null>(null)

  // Turning USB audio on makes the MD-7 leave this computer, so say why it has gone.
  const [handedOver, setHandedOver] = useState(false)
  const usbAudio = values.get('usbAudio')
  useEffect(() => {
    if (usbAudio === 1) setHandedOver(true)
    else if (usbAudio === 0) setHandedOver(false)
  }, [usbAudio])
  // Turning USB MIDI off takes the MD-7's USB port away from this editor just the same.
  const usbMidi = values.get('usbMidi')
  const [midiOff, setMidiOff] = useState(false)
  useEffect(() => {
    if (usbMidi === 0) setMidiOff(true)
    else if (usbMidi === 1) setMidiOff(false)
  }, [usbMidi])

  const statusText = () => {
    if (handedOver) return t('live.handedOver')
    if (midiOff) return t('live.usbMidi.off')
    if (status === 'midi') {
      return monitor.state.error ? errorMessage(t, monitor.state.error) : t('live.status.midi')
    }
    if (status === 'no-md7' || status === 'connecting' || status === 'unsupported') {
      return t(`live.status.${status}`)
    }
    return null
  }

  const message = statusText() ?? (problem && paramProblem(t, problem, params, i18n.language))
  const failed = status === 'failed' && !handedOver && !midiOff
  const outdated = status === 'unsupported' && !handedOver && !midiOff
  const unavailable = status !== 'ready'
  // The sound's panels are in a narrow window, where a notice floating over them would hide them.
  const compact = group === 'sound'
  // Before MIDI is asked for, the window's title bar says so, and the message only describes the
  // controls it disables.
  const inTitleBar = compact && status === 'midi' && !monitor.state.error
  // So what stays until something is done about it sits above them instead.
  const noticesAbove = compact && unavailable && status !== 'connecting' && !inTitleBar
  // The Sound design window leaves connecting to the header.
  const offerConnect =
    group === 'settings' &&
    status === 'midi' &&
    monitor.state.error !== 'midi.unsupported' &&
    monitor.state.error !== 'midi.insecure-context'
  const olderId = `${id}-older`
  const isOlder = (def: ParamDef) =>
    olderPages && def.address !== undefined && def.address.page >= 2
  /** Bluetooth MIDI can't go on while USB MIDI is, and this editor only reaches the MD-7 by USB. */
  const lockedReason = (def: ParamDef) =>
    def.id === 'bluetoothMidi' && usbMidi === 1 ? t('live.bluetoothLocked') : undefined
  const unbuilt = params.filter((def) => !def.address)

  // The amplitude envelope, drawn and dragged on the scale of the Juno patches' (0 to 127).
  const envelope = {
    envAttack: values.get('attack') ?? 0,
    envDecay: values.get('decay') ?? 0,
    envSustain: values.get('sustain') ?? 127,
    envRelease: values.get('release') ?? 0,
  }
  const dragEnvelope = (point: number, x: number, y: number) => {
    if (unavailable) return
    const changed = junoEnvelopeAt(envelope, point, x, y)
    const names = {
      envAttack: 'attack',
      envDecay: 'decay',
      envSustain: 'sustain',
      envRelease: 'release',
    }
    for (const [key, value] of Object.entries(changed)) {
      const def = params.find((each) => each.id === names[key as keyof typeof names])
      if (def && value !== envelope[key as keyof typeof envelope]) set(def, value)
    }
  }

  const change = (def: ParamDef, value: number) => {
    if (def.id === 'usbAudio' && value === 1) setAsking('usbAudio')
    else if (def.id === 'usbMidi' && value === 0) setAsking('usbMidi')
    else set(def, value)
  }

  return (
    <div className={cn('flex flex-col', compact ? 'gap-2' : 'gap-4')}>
      {/* Notices float over the panels, from a strip with no height of its own, so one arriving or
          going never moves a control. Sticky, so why a control far down the page was refused is
          in view beside it. The status is always present, so what arrives in it is announced. */}
      <div
        className={cn(
          !noticesAbove && 'pointer-events-none sticky top-2 z-10 h-0',
          !noticesAbove && (compact ? '-mb-2' : '-mb-4'),
        )}
      >
        <div
          className={cn(
            'flex flex-col items-start gap-2 *:pointer-events-auto',
            !noticesAbove && 'absolute inset-x-0 top-0',
          )}
        >
          <div id={statusId} role="status" className="w-full empty:hidden">
            {inTitleBar ? (
              <p className="sr-only">{message}</p>
            ) : message !== null && !failed ? (
              <Notice tone="info">
                {message} {outdated && <FirmwareUpdateLink />}
              </Notice>
            ) : (
              olderPages &&
              status === 'ready' &&
              !failed && (
                <Notice id={olderId} tone="info">
                  {t('live.olderPages')} <FirmwareUpdateLink />
                </Notice>
              )
            )}
          </div>
          {failed && (
            <Notice id={`${id}-error`} tone="error" role="alert" className="w-full">
              {errorMessage(t, error ?? 'unknown')}
            </Notice>
          )}
          {offerConnect && <ConnectMidiButton monitor={monitor} aria-describedby={statusId} />}
          {(status === 'unsupported' || failed) && (
            <Button icon={<RotateCw size={16} aria-hidden />} onClick={retry}>
              {t('live.retry')}
            </Button>
          )}
        </div>
      </div>
      {unbuilt.length > 0 && (
        <FirmwareNote id={`${id}-unbuilt`}>{t('live.unbuilt.body')}</FirmwareNote>
      )}
      <div className={cn('flex flex-col', compact ? 'gap-2' : 'gap-4')}>
        {LAYOUT[group].map((row, rowIndex) => (
          <div key={row[0].key} className={cn('grid gap-4', COLUMNS[group][rowIndex])}>
            {row.map(({ key, ids, header }) => {
              const here = ids.flatMap((each) => params.find((def) => def.id === each) ?? [])
              const headerDef = params.find((def) => def.id === header)
              const titleId = `${id}-${key}`
              const control = (def: ParamDef) =>
                def.address ? (
                  <ParamControl
                    key={def.id}
                    def={def}
                    value={unavailable ? undefined : values.get(def.id)}
                    describedBy={
                      unavailable
                        ? failed
                          ? `${id}-error`
                          : statusId
                        : isOlder(def)
                          ? olderId
                          : undefined
                    }
                    locked={lockedReason(def)}
                    lockable={def.id === 'bluetoothMidi'}
                    compact={compact}
                    onChange={(value) => change(def, value)}
                  />
                ) : (
                  <GatedControl key={def.id} def={def} noteId={`${id}-unbuilt`} bare />
                )
              const toggles = here.filter(isToggle).map(control)
              const choices = here.filter(isChoice).map(control)
              const knobs = here.filter((def) => !isToggle(def) && !isChoice(def)).map(control)
              const controls = (
                <div
                  className={
                    compact
                      ? 'grid grid-cols-4 justify-items-center gap-x-2'
                      : 'flex flex-wrap items-center justify-center gap-x-6 gap-y-4'
                  }
                >
                  {toggles.length > 0 && <div className="flex flex-col gap-3">{toggles}</div>}
                  {choices}
                  {knobs}
                </div>
              )
              return (
                <Panel
                  key={key}
                  compact={compact}
                  labelledBy={titleId}
                  title={tKey(t, `live.section.${key}`)}
                  actions={
                    headerDef && (
                      <>
                        {/* Numbers alone don't say what they set; a filter's type does. */}
                        {headerDef.id === 'octave' && (
                          <span aria-hidden className="text-xs text-muted-foreground">
                            {tKey(t, headerDef.labelKey)}
                          </span>
                        )}
                        <Segmented
                          def={headerDef}
                          value={unavailable ? undefined : values.get(headerDef.id)}
                          describedBy={
                            unavailable ? (failed ? `${id}-error` : statusId) : undefined
                          }
                          onChange={(value) => change(headerDef, value)}
                        />
                      </>
                    )
                  }
                >
                  {key === 'envelope' ? (
                    <div className={cn('flex flex-col', compact ? 'gap-2' : 'gap-3')}>
                      <div className={unavailable ? 'opacity-40' : undefined}>
                        <EnvelopeGraph
                          path={junoEnvelopePath(envelope)}
                          points={junoEnvelopePoints(envelope)}
                          compact={compact}
                          onDrag={dragEnvelope}
                        />
                      </div>
                      {controls}
                    </div>
                  ) : (
                    controls
                  )}
                </Panel>
              )
            })}
          </div>
        ))}
      </div>
      <ConfirmDialog
        open={asking !== null}
        title={t(`live.${asking ?? 'usbAudio'}.title`)}
        confirmLabel={t(`live.${asking ?? 'usbAudio'}.confirm`)}
        closeLabel={t(`live.${asking ?? 'usbAudio'}.close`)}
        onCancel={() => setAsking(null)}
        onConfirm={() => {
          const wanted = asking
          setAsking(null)
          const def = params.find((each) => each.id === wanted)
          if (def) set(def, wanted === 'usbAudio' ? 1 : 0)
        }}
      >
        <p>{t(`live.${asking ?? 'usbAudio'}.body`)}</p>
      </ConfirmDialog>
    </div>
  )
}
