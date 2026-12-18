/**
 * The Sound and Settings screens: the MD-7's own values over USB, read, changed and followed live
 * (docs/plan/sysex-sync.md §6). What the firmware has no parameter for is shown disabled.
 */
import { RotateCw } from 'lucide-react'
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
} from '@/lib/params/definitions'
import type { ParamDef } from '@/lib/params/types'
import { FACTORY_PATCHES } from '@/lib/patches/factory'
import { errorMessage, paramValue, tKey } from '@/components/messages'
import { FirmwareNote } from '@/components/gated/firmware-note'
import { GatedControl } from '@/components/gated/gated-screen'
import { ConnectMidiButton } from '@/components/shell/md7-link'
import { ConfirmDialog } from '@/components/ui/confirm-dialog'
import { Button, Notice, Panel, inputClass } from '@/components/ui/controls'
import { Knob } from '@/components/ui/knob'

type Group = 'sound' | 'settings'

const GROUPS = {
  sound: { pages: [PAGE_SOUND], params: SOUND_PARAMS },
  settings: { pages: [PAGE_SETTINGS, PAGE_MIDI, PAGE_VOLUMES], params: SETTINGS_PARAMS },
}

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

function ParamControl({
  def,
  value,
  describedBy,
  locked,
  onChange,
}: {
  def: ParamDef
  /** `undefined` while the MD-7 hasn't said, which disables the control. */
  value: number | undefined
  describedBy: string | undefined
  /** Why the MD-7 won't take a change just now, which disables the control. */
  locked?: string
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

  const label = (
    <label htmlFor={id} className="text-heading">
      {tKey(t, def.labelKey)}
    </label>
  )

  return (
    <div className="flex flex-col gap-1 border border-border bg-background p-3 text-sm">
      {choices ? (
        <>
          {label}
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
        </>
      ) : (
        <div className="flex items-center gap-3">
          <Knob
            id={id}
            disabled={disabled}
            aria-describedby={described}
            aria-valuetext={text}
            min={def.min}
            max={def.max}
            value={value ?? def.default}
            onValueChange={onChange}
          />
          <div className="flex min-w-0 flex-1 flex-wrap items-baseline justify-between gap-2">
            {label}
            <output htmlFor={id} className="font-mono text-xs">
              {text}
            </output>
          </div>
        </div>
      )}
      {locked && (
        <p id={lockedId} className="text-xs text-muted-foreground">
          {locked}
        </p>
      )}
      {def.id === 'bend' && (
        // Pitch bend has no spring here: it stays until it is set back.
        <Button size="sm" className="self-start" disabled={!value} onClick={() => onChange(0)}>
          {t('live.centre')}
        </Button>
      )}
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
  const built = params.filter((def) => def.address)
  const unbuilt = params.filter((def) => !def.address)

  const change = (def: ParamDef, value: number) => {
    if (def.id === 'usbAudio' && value === 1) setAsking('usbAudio')
    else if (def.id === 'usbMidi' && value === 0) setAsking('usbMidi')
    else set(def, value)
  }

  return (
    <div className="flex flex-col gap-4">
      <h2 className="sr-only">{t(`live.${group}.title`)}</h2>
      <p className="text-sm text-muted-foreground">{t(`live.${group}.intro`)}</p>
      {/* Always present, so what arrives in it is announced. Sticky, so why a control far down
          the page was refused is in view beside it. */}
      <div id={statusId} role="status" className="sticky top-2 z-10 empty:hidden">
        {message !== null && !failed && <Notice tone="info">{message}</Notice>}
      </div>
      {failed && (
        <Notice id={`${id}-error`} tone="error" role="alert">
          {errorMessage(t, error ?? 'unknown')}
        </Notice>
      )}
      {olderPages && status === 'ready' && (
        <Notice id={olderId} tone="info">
          {t('live.olderPages')}
        </Notice>
      )}
      {offerConnect && (
        <ConnectMidiButton monitor={monitor} className="self-start" aria-describedby={statusId} />
      )}
      {(status === 'unsupported' || failed) && (
        <Button className="self-start" icon={<RotateCw size={16} aria-hidden />} onClick={retry}>
          {t('live.retry')}
        </Button>
      )}
      <Panel>
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {built.map((def) => (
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
              onChange={(value) => change(def, value)}
            />
          ))}
        </div>
      </Panel>
      {unbuilt.length > 0 && (
        <>
          <h3 className="text-base text-heading">{t('live.unbuilt.title')}</h3>
          <FirmwareNote id={`${id}-unbuilt`}>{t('live.unbuilt.body')}</FirmwareNote>
          <Panel>
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
              {unbuilt.map((def) => (
                <GatedControl key={def.id} def={def} noteId={`${id}-unbuilt`} />
              ))}
            </div>
          </Panel>
        </>
      )}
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
