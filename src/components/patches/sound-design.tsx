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
import { InfoTip } from '@/components/ui/info-tip'
import type { Dial } from './panel-group'
import { shortText, soundLabel } from './sound-label'
import {
  FilterGraph,
  SoundEnvelope,
  SoundKnob,
  SoundKnobs,
  SoundSection,
  SoundSwitch,
} from './sound-panel'

type Knob = Exclude<Md7SoundControl, 'filterType'>

const GROUPS: { id: 'filter' | 'envelope' | 'modulation'; dial: Dial; knobs: Knob[] }[] = [
  { id: 'filter', dial: 'filter', knobs: ['cutoff', 'resonance', 'filterEnv', 'keyTracking'] },
  { id: 'envelope', dial: 'envelope', knobs: ['attack', 'decay', 'sustain', 'release'] },
  { id: 'modulation', dial: 'mod', knobs: ['mod', 'vibrato'] },
]

/** The knobs with a dial colour other than their section's. */
const DIALS: Partial<Record<Knob, Dial>> = {
  resonance: 'resonance',
  filterEnv: 'envelope',
  keyTracking: 'keyboard',
  attack: 'attack',
  decay: 'decay',
  sustain: 'sustain',
  release: 'release',
  vibrato: 'vibrato',
}

/** Where a knob turns from while the MD-7's value isn't known. */
const RESTING: Partial<Record<Knob, number>> = { cutoff: 127, mod: 0, vibrato: 0 }

const SOUND_PAGES = [PAGE_SOUND]

/** The sound controls over plain MIDI messages: values as the MD-7 sends them, 0 to 127. */
function MidiSound({ control }: { control: ReturnType<typeof useMd7Control> }) {
  const { t } = useTranslation()
  const { values, set } = control
  const filterType =
    values.filterType === undefined ? undefined : Math.floor(values.filterType / 32)
  const label = (knob: Knob) => {
    const full = t(`md7Control.control.${knob}`)
    const cut = knob === 'filterEnv' || knob === 'keyTracking'
    return soundLabel(full, cut ? shortText(t, `params.${knob}`) : full)
  }
  return (
    <div className="flex flex-col gap-2">
      {GROUPS.map(({ id, dial, knobs }) => (
        <SoundSection
          key={id}
          title={t(`md7Control.group.${id}`)}
          dial={dial}
          actions={
            id === 'filter' && (
              <SoundSwitch
                legend={t('md7Control.control.filterType')}
                dial="type"
                options={MD7_FILTER_TYPES.map((text, value) => ({ text, value }))}
                value={filterType}
                onChange={(position) => set('filterType', md7FilterTypeValue(position))}
              />
            )
          }
        >
          {id === 'filter' && (
            <FilterGraph type={filterType} cutoff={values.cutoff} resonance={values.resonance} />
          )}
          {id === 'envelope' && <SoundEnvelope values={values} onChange={set} />}
          <SoundKnobs>
            {knobs.map((knob) => (
              <SoundKnob
                key={knob}
                label={label(knob)}
                dial={DIALS[knob]}
                min={0}
                max={127}
                value={values[knob]}
                resting={RESTING[knob] ?? 64}
                valueText={String(values[knob] ?? t('md7Control.unset'))}
                onChange={(value) => set(knob, value)}
              />
            ))}
          </SoundKnobs>
        </SoundSection>
      ))}
    </div>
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
  // Closing the window stops this, which centres a pitch bend made here: it has no spring.
  const live = useParams(SOUND_PAGES, monitor.state)
  const control = useMd7Control(monitor.state, monitor.actions.subscribe)
  const { connected, heard, read } = control
  const byMidi = connected && (live.status === 'no-md7' || live.status === 'unsupported')

  // The window is at the end of the page, so opening it takes focus there.
  useEffect(() => body.current?.focus({ preventScroll: true }), [])
  // Its controls arriving reads again, in case the MD-7 wasn't in Free Play when it connected.
  useEffect(() => {
    if (byMidi) read()
  }, [byMidi, read])

  return (
    <FloatingWindow
      title={t('soundDesign.title')}
      info={
        byMidi && (
          <InfoTip hover>
            {t('md7Control.needs')} {t('md7Control.unread')}
          </InfoTip>
        )
      }
      note={access !== 'ready' && !error ? t('app.midi.off') : undefined}
      closeLabel={t('soundDesign.close')}
      onClose={onClose}
      closeOnEscape
      tall
      width="w-[min(22rem,calc(100vw-1rem))]"
      placement="top-2 right-2 sm:top-41 sm:right-6"
    >
      <div ref={body} tabIndex={-1} className="p-2 outline-none">
        {byMidi ? (
          <>
            <MidiSound control={control} />
            {/* Under the controls, so they keep their place when the MD-7 answers. */}
            {!heard && (
              <p className="mt-2 text-xs text-muted-foreground">{t('md7Control.needs')}</p>
            )}
            {live.status === 'unsupported' && (
              <div className="mt-2 flex flex-wrap items-center gap-3 text-xs">
                <p>{t('md7Control.older')}</p>
                <FirmwareUpdateLink />
                <Button icon={<RotateCw size={16} aria-hidden />} onClick={live.retry}>
                  {t('live.retry')}
                </Button>
              </div>
            )}
          </>
        ) : (
          <ParamPanels group="sound" live={live} monitor={monitor} />
        )}
      </div>
    </FloatingWindow>
  )
}
