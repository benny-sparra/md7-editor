/**
 * The Sound and Settings screens: the MD-7's own values over USB, read, changed and followed live
 * (docs/plan/sysex-sync.md §6). What the firmware has no parameter for is shown disabled.
 */
import { Crosshair, RotateCw } from 'lucide-react'
import { useEffect, useId, useState } from 'react'
import { useTranslation } from 'react-i18next'

import type { MonitorActions, MonitorState } from '@/hooks/use-monitor'
import { useParams } from '@/hooks/use-params'
import {
  PAGE_MIDI,
  PAGE_SETTINGS,
  PAGE_SOUND,
  PAGE_VOLUMES,
  SETTINGS_PARAMS,
  SOUND_PARAMS,
  isToggle,
} from '@/lib/params/definitions'
import type { ParamDef } from '@/lib/params/types'
import { FACTORY_PATCHES } from '@/lib/patches/factory'
import { errorMessage, paramValue, tKey } from '@/components/messages'
import { FirmwareNote } from '@/components/gated/firmware-note'
import { GatedControl } from '@/components/gated/gated-screen'
import { ConnectMidiButton } from '@/components/shell/md7-link'
import { ConfirmDialog } from '@/components/ui/confirm-dialog'
import { Button, Notice, inputClass } from '@/components/ui/controls'
import { cn } from '@/lib/utils'
import { Knob } from '@/components/ui/knob'
import { LampButton } from '@/components/ui/lamp-button'
import { Grille } from '@/components/ui/grille'
import { InfoTip } from '@/components/ui/info-tip'
import { Combobox } from '@/components/ui/combobox'
import { EnvelopeGraph } from '@/components/patches/envelope-graph'
import { junoEnvelopeAt, junoEnvelopePath, junoEnvelopePoints } from '@/lib/patches/juno-view'

type Group = 'sound' | 'settings'

const GROUPS = {
  sound: { pages: [PAGE_SOUND], params: SOUND_PARAMS },
  settings: { pages: [PAGE_SETTINGS, PAGE_MIDI, PAGE_VOLUMES], params: SETTINGS_PARAMS },
}

interface Section {
  key: string
  ids: readonly string[]
  /** A parameter chosen from a short list, shown as a segmented control in the panel's header. */
  header?: string
}

/**
 * The panels each screen is split into, by parameter id, in rows: panels in one row sit side by
 * side on a wide screen, in the widths `COLUMNS` gives. Every parameter belongs to one panel.
 */
const LAYOUT: Record<Group, Section[][]> = {
  sound: [
    [
      { key: 'performance', ids: ['bend', 'mod', 'vibrato'] },
      { key: 'play', ids: ['patch', 'arpBpm'], header: 'octave' },
    ],
    [
      {
        key: 'filter',
        ids: ['filterCutoff', 'filterResonance', 'filterEnv', 'keyTracking'],
        header: 'filterType',
      },
      { key: 'envelope', ids: ['attack', 'decay', 'sustain', 'release'] },
    ],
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
  sound: ['lg:grid-cols-[auto_minmax(0,1fr)]', 'lg:grid-cols-2'],
  settings: [
    'lg:grid-cols-[minmax(0,3fr)_minmax(0,1fr)]',
    'lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]',
  ],
}

/** Whether a parameter is chosen from a list (a dropdown) and not turned as a knob. */
const isChoice = (def: ParamDef) => !isToggle(def) && (Boolean(def.options) || def.id === 'patch')

/** Names for the values of a parameter chosen from a list, or `null` for one turned as a knob. */
function useChoices(def: ParamDef): [number, string][] | null {
  const { t, i18n } = useTranslation()
  const values = () => Array.from({ length: def.max - def.min + 1 }, (_, i) => def.min + i)
  if (def.options) return values().map((v) => [v, tKey(t, def.options![v - def.min])])
  if (def.id === 'octave') {
    return values().map((v) => [v, paramValue(t, def.format(v), i18n.language)])
  }
  if (def.id !== 'patch') return null
  // Past the factory patches come the MD-7's user sample slots.
  const names = new Map(FACTORY_PATCHES.map((patch) => [patch.index, patch.name]))
  return values().map((v) => {
    const name = names.get(v)
    return [v, name ? t('live.patch', { number: v, name }) : t('live.userPatch', { number: v })]
  })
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
      className="flex flex-wrap overflow-hidden rounded-sm border border-field-edge text-xs"
    >
      <legend className="sr-only">{tKey(t, def.labelKey)}</legend>
      {choices.map(([v, label]) => (
        <label
          key={v}
          className={cn(
            'cursor-pointer border-r border-field-edge px-2.5 py-1 last:border-r-0 has-focus-visible:outline-2 has-focus-visible:-outline-offset-2 has-focus-visible:outline-glow has-disabled:cursor-not-allowed has-disabled:opacity-60',
            value === v ? 'machined-accent text-on-accent' : 'text-muted-foreground',
          )}
        >
          <input
            type="radio"
            name={name}
            className="sr-only"
            checked={value === v}
            onChange={() => onChange(v)}
          />
          {label}
        </label>
      ))}
    </fieldset>
  )
}

function ParamControl({
  def,
  value,
  describedBy,
  locked,
  lockable,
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
  onChange: (value: number) => void
}) {
  const { t, i18n } = useTranslation()
  const id = useId()
  const choices = useChoices(def)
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

  const label = (
    <label htmlFor={id} className="text-heading">
      {tKey(t, def.labelKey)}
    </label>
  )

  if (choices) {
    return (
      <div className="flex min-w-48 flex-1 flex-col gap-2 text-sm">
        {label}
        {def.id === 'patch' ? (
          <Combobox
            id={id}
            options={choices}
            value={value}
            disabled={disabled}
            aria-describedby={described}
            text={text}
            filterLabel={t('live.patchFilter')}
            emptyText={t('live.patchNone')}
            onChange={onChange}
          />
        ) : (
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
        )}
        {lockedNote}
      </div>
    )
  }

  return (
    <div className="flex w-24 flex-col items-center gap-2 text-center text-sm">
      {label}
      <Knob
        id={id}
        size={64}
        disabled={disabled}
        aria-describedby={described}
        aria-valuetext={text}
        min={def.min}
        max={def.max}
        value={value ?? def.default}
        onValueChange={onChange}
      />
      <div className="flex items-center gap-1">
        <output htmlFor={id} className="font-mono text-sm text-chrome-ink">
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

export function ParamsScreen({
  group,
  monitor,
}: {
  group: Group
  monitor: { state: MonitorState; actions: MonitorActions }
}) {
  const { t, i18n } = useTranslation()
  const id = useId()
  const statusId = `${id}-status`
  const { pages, params } = GROUPS[group]
  const { status, error, olderPages, values, problem, set, retry } = useParams(pages, monitor.state)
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

  const problemText = () => {
    if (!problem) return null
    const def = params.find((each) => each.id === problem.id)
    if (!def) return null
    const name = tKey(t, def.labelKey)
    if (problem.code === 'kept') {
      const value = paramValue(t, def.format(problem.value), i18n.language)
      if (def.id === 'octave') return t('live.kept.octave', { value })
      if (def.id === 'patch') return t('live.kept.patch')
      return t('live.kept.other', { name, value })
    }
    if (problem.code === 'busy') return t('live.busy', { name })
    return t('live.failed', { name, reason: errorMessage(t, `device.${problem.code}`) })
  }

  const message = statusText() ?? problemText()
  const failed = status === 'failed' && !handedOver && !midiOff
  const unavailable = status !== 'ready'
  const offerConnect =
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
    <div className="flex flex-col gap-4">
      <h2 className="sr-only">{t(`live.${group}.title`)}</h2>
      {/* Notices float over the panels, from a strip with no height of its own, so one arriving or
          going never moves a control. Sticky, so why a control far down the page was refused is
          in view beside it. The status is always present, so what arrives in it is announced. */}
      <div className="pointer-events-none sticky top-2 z-10 -mb-4 h-0">
        <div className="absolute inset-x-0 top-0 flex flex-col items-start gap-2 *:pointer-events-auto">
          <div id={statusId} role="status" className="w-full empty:hidden">
            {message !== null && !failed ? (
              <Notice tone="info">{message}</Notice>
            ) : (
              olderPages &&
              status === 'ready' &&
              !failed && (
                <Notice id={olderId} tone="info">
                  {t('live.olderPages')}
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
      <div className="flex flex-col gap-4">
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
                    onChange={(value) => change(def, value)}
                  />
                ) : (
                  <GatedControl key={def.id} def={def} noteId={`${id}-unbuilt`} bare />
                )
              const toggles = here.filter(isToggle).map(control)
              const choices = here.filter(isChoice).map(control)
              const knobs = here.filter((def) => !isToggle(def) && !isChoice(def)).map(control)
              const controls = (
                <div className="flex flex-wrap items-center justify-center gap-x-6 gap-y-4">
                  {toggles.length > 0 && <div className="flex flex-col gap-3">{toggles}</div>}
                  {choices}
                  {knobs}
                </div>
              )
              return (
                <section
                  key={key}
                  aria-labelledby={titleId}
                  className="rounded-sm border border-border bg-surface p-4 pt-3"
                >
                  <header className="mb-3 flex items-center gap-3 border-b border-border pb-2">
                    <Grille slots={2} className="h-4" />
                    <h3
                      id={titleId}
                      className="font-display text-sm leading-none font-semibold tracking-[0.14em] text-muted-foreground uppercase"
                    >
                      {tKey(t, `live.section.${key}`)}
                    </h3>
                    <span className="flex-1" />
                    {headerDef && (
                      <Segmented
                        def={headerDef}
                        value={unavailable ? undefined : values.get(headerDef.id)}
                        describedBy={unavailable ? (failed ? `${id}-error` : statusId) : undefined}
                        onChange={(value) => change(headerDef, value)}
                      />
                    )}
                  </header>
                  {key === 'envelope' ? (
                    <div className="flex flex-col gap-3">
                      <div className={unavailable ? 'opacity-40' : undefined}>
                        <EnvelopeGraph
                          path={junoEnvelopePath(envelope)}
                          points={junoEnvelopePoints(envelope)}
                          onDrag={dragEnvelope}
                        />
                      </div>
                      {controls}
                    </div>
                  ) : (
                    controls
                  )}
                </section>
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
