/**
 * The "Sound design" window, opened from the button at the end of the nav on any screen: a
 * connected MD-7's sound, read, changed and followed live.
 * Over Bluetooth, and on firmware from before SysEx, it goes by plain MIDI messages instead, in
 * Free Play only.
 */
import { RotateCw } from 'lucide-react'
import { useEffect, useRef } from 'react'
import { useTranslation } from 'react-i18next'

import { useMd7Control } from '@/hooks/use-md7-control'
import type { MonitorActions, MonitorState } from '@/hooks/use-monitor'
import { useParams } from '@/hooks/use-params'
import { PAGE_SOUND } from '@/lib/params/definitions'
import { MD7_FILTER_TYPES, md7FilterTypeValue, type Md7SoundControl } from '@/lib/midi/md7-control'
import { FirmwareUpdateLink } from '@/components/gated/firmware-note'
import { ParamPanels } from '@/components/params/params-screen'
import { FloatingWindow } from '@/components/shell/floating-window'
import { Button } from '@/components/ui/controls'
import { PanelGroup, PanelKnob, PanelSwitch } from './panel-group'

type Knob = Exclude<Md7SoundControl, 'filterType'>

const GROUPS: { id: 'filter' | 'envelope' | 'modulation'; knobs: Knob[] }[] = [
  { id: 'filter', knobs: ['cutoff', 'resonance', 'filterEnv', 'keyTracking'] },
  { id: 'envelope', knobs: ['attack', 'decay', 'sustain', 'release'] },
  { id: 'modulation', knobs: ['mod', 'vibrato'] },
]

/** Where a knob points while the MD-7's value isn't known. */
const RESTING: Partial<Record<Knob, number>> = { cutoff: 127, mod: 0, vibrato: 0 }

const SOUND_PAGES = [PAGE_SOUND]

/** The sound controls over plain MIDI messages: values as the MD-7 sends them, 0 to 127. */
function MidiSound({ control }: { control: ReturnType<typeof useMd7Control> }) {
  const { t } = useTranslation()
  return (
    <>
      <p className="text-sm text-muted-foreground">
        {t('md7Control.needs')} {t('md7Control.unread')}
      </p>
      <div className="mt-2 flex flex-wrap items-start gap-2">
        {GROUPS.map(({ id, knobs }) => (
          <PanelGroup key={id} title={t(`md7Control.group.${id}`)}>
            <ul className="flex flex-wrap gap-2">
              {id === 'filter' && (
                <PanelSwitch
                  label={t('md7Control.control.filterType')}
                  options={MD7_FILTER_TYPES}
                  position={
                    control.values.filterType === undefined
                      ? -1
                      : Math.floor(control.values.filterType / 32)
                  }
                  onSelect={(position) => control.set('filterType', md7FilterTypeValue(position))}
                />
              )}
              {knobs.map((knob) => (
                <PanelKnob
                  key={knob}
                  label={t(`md7Control.control.${knob}`)}
                  min={0}
                  max={127}
                  value={control.values[knob] ?? RESTING[knob] ?? 64}
                  valueText={String(control.values[knob] ?? t('md7Control.unset'))}
                  onChange={(value) => control.set(knob, value)}
                />
              ))}
            </ul>
          </PanelGroup>
        ))}
      </div>
    </>
  )
}

export function SoundDesignWindow({
  monitor,
  onClose,
}: {
  monitor: { state: MonitorState; actions: MonitorActions }
  onClose: () => void
}) {
  const { t } = useTranslation()
  const body = useRef<HTMLDivElement>(null)
  const { access, error } = monitor.state
  // The window is at the end of the page, so opening it takes focus there.
  useEffect(() => body.current?.focus({ preventScroll: true }), [])
  return (
    <FloatingWindow
      title={t('soundDesign.title')}
      note={access !== 'ready' && !error ? t('app.midi.off') : undefined}
      closeLabel={t('soundDesign.close')}
      onClose={onClose}
      closeOnEscape
      tall
      width="w-[min(28rem,calc(100vw-1rem))]"
      placement="top-2 right-2 sm:top-41 sm:right-6"
    >
      <div ref={body} tabIndex={-1} className="p-2 outline-none">
        <SoundDesign monitor={monitor} />
      </div>
    </FloatingWindow>
  )
}

function SoundDesign({ monitor }: { monitor: { state: MonitorState; actions: MonitorActions } }) {
  const { t } = useTranslation()
  // Closing the window stops this, which centres a pitch bend made here: it has no spring.
  const live = useParams(SOUND_PAGES, monitor.state)
  const control = useMd7Control(monitor.state, monitor.actions.subscribe)
  const { connected, read } = control
  const byMidi = connected && (live.status === 'no-md7' || live.status === 'unsupported')

  // Its controls arriving reads again, in case the MD-7 wasn't in Free Play when it connected.
  useEffect(() => {
    if (byMidi) read()
  }, [byMidi, read])

  if (!byMidi) return <ParamPanels group="sound" live={live} monitor={monitor} />
  return (
    <>
      <MidiSound control={control} />
      {live.status === 'unsupported' && (
        <div className="mt-3 flex flex-wrap items-center gap-3 text-sm">
          <p>{t('md7Control.older')}</p>
          <FirmwareUpdateLink />
          <Button icon={<RotateCw size={16} aria-hidden />} onClick={live.retry}>
            {t('live.retry')}
          </Button>
        </div>
      )}
    </>
  )
}
