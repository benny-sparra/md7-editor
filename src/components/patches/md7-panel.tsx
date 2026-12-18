/**
 * The connected MD-7 on the Patches screen: the patch picked in the list loads on it, and its
 * Free Play sound controls can be read and set from here.
 */
import { useId } from 'react'
import { useTranslation } from 'react-i18next'

import { useMd7Control } from '@/hooks/use-md7-control'
import type { MonitorActions, MonitorState } from '@/hooks/use-monitor'
import { FACTORY_PATCHES } from '@/lib/patches/factory'
import { MD7_FILTER_TYPES, md7FilterTypeValue, type Md7SoundControl } from '@/lib/midi/md7-control'
import { Switch } from '@/components/ui/switch'
import { PanelGroup, PanelKnob, PanelSwitch } from './panel-group'

type Knob = Exclude<Md7SoundControl, 'filterType'>

const GROUPS: { id: 'filter' | 'envelope' | 'modulation'; knobs: Knob[] }[] = [
  { id: 'filter', knobs: ['cutoff', 'resonance', 'filterEnv', 'keyTracking'] },
  { id: 'envelope', knobs: ['attack', 'decay', 'sustain', 'release'] },
  { id: 'modulation', knobs: ['mod', 'vibrato'] },
]

/** Where a knob points while the MD-7's value isn't known. */
const RESTING: Partial<Record<Knob, number>> = { cutoff: 127, mod: 0, vibrato: 0 }

export function Md7Panel({
  monitor,
  subscribe,
  patch,
  ownPatch,
}: {
  monitor: MonitorState
  subscribe: MonitorActions['subscribe']
  /** The factory patch picked in the list. */
  patch: number | null
  /** The name of the picked patch when it's one of the user's own, which the MD-7 can't load. */
  ownPatch: string | null
}) {
  const { t } = useTranslation()
  const control = useMd7Control(monitor, subscribe, patch)
  const headingId = useId()
  if (!control.connected) return null

  const { loaded } = control
  const loadedName = FACTORY_PATCHES.find((entry) => entry.index === loaded?.patch)?.name
  const status = () => {
    if (ownPatch) return t('md7Control.own', { name: ownPatch })
    if (loaded?.reported) {
      // Past the factory patches come the sample slots, numbered as on the MD-7.
      return loadedName
        ? t('md7Control.current', { name: loadedName })
        : t('md7Control.currentSlot', { number: loaded.patch })
    }
    if (!control.follow) return t('md7Control.notFollowing')
    return loadedName && loaded?.patch === patch
      ? t('md7Control.sent', { name: loadedName })
      : t('md7Control.pick')
  }

  return (
    <section
      aria-labelledby={headingId}
      className="flex flex-col gap-2 rounded-sm border border-border p-3"
    >
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <h3
          id={headingId}
          className="font-display text-sm font-semibold tracking-[0.14em] text-muted-foreground uppercase"
        >
          {t('md7Control.title')}
        </h3>
        <Switch
          label={t('md7Control.follow')}
          checked={control.follow}
          onChange={control.setFollow}
        />
      </div>
      <p role="status" className="text-sm text-heading">
        {status()}
      </p>
      <p className="text-sm text-muted-foreground">{t('md7Control.needs')}</p>
      {/* Opening it reads again, in case the MD-7 wasn't in Free Play when it connected. */}
      <details onToggle={(event) => event.currentTarget.open && control.read()}>
        <summary className="cursor-pointer text-sm text-heading">{t('md7Control.sound')}</summary>
        <p className="mt-2 text-sm text-muted-foreground">{t('md7Control.unread')}</p>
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
      </details>
    </section>
  )
}
