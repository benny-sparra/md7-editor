/**
 * The connected MD-7 on the Patches screen: the patch picked in the list loads on it, and its
 * Free Play sound controls can be set from here.
 */
import { useId } from 'react'
import { useTranslation } from 'react-i18next'

import { useMd7Control } from '@/hooks/use-md7-control'
import type { MonitorState } from '@/hooks/use-monitor'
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

/** Where a knob points before it has been set, when the MD-7's value isn't known. */
const RESTING: Partial<Record<Knob, number>> = { cutoff: 127, mod: 0, vibrato: 0 }

export function Md7Panel({
  monitor,
  patch,
  ownPatch,
}: {
  monitor: MonitorState
  /** The factory patch picked in the list. */
  patch: number | null
  /** The name of the picked patch when it's one of the user's own, which the MD-7 can't load. */
  ownPatch: string | null
}) {
  const { t } = useTranslation()
  const control = useMd7Control(monitor, patch)
  const headingId = useId()
  const loadedName = FACTORY_PATCHES.find((entry) => entry.index === control.loaded)?.name

  return (
    <section
      aria-labelledby={headingId}
      className="flex flex-col gap-2 rounded-sm border border-border p-3"
    >
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <h3
          id={headingId}
          className="font-display text-[10px] tracking-[0.14em] text-muted-foreground uppercase"
        >
          {t('md7Control.title')}
        </h3>
        {control.connected && (
          <Switch
            label={t('md7Control.follow')}
            checked={control.follow}
            onChange={control.setFollow}
          />
        )}
      </div>
      {!control.connected ? (
        <p className="text-sm text-muted-foreground">{t('md7Control.connect')}</p>
      ) : (
        <>
          <p role="status" className="text-sm text-heading">
            {ownPatch
              ? t('md7Control.own', { name: ownPatch })
              : control.follow && loadedName && control.loaded === patch
                ? t('md7Control.sent', { name: loadedName })
                : control.follow
                  ? t('md7Control.pick')
                  : t('md7Control.notFollowing')}
          </p>
          <p className="text-sm text-muted-foreground">{t('md7Control.needs')}</p>
          <details>
            <summary className="cursor-pointer text-sm text-heading">
              {t('md7Control.sound')}
            </summary>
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
                        onSelect={(position) =>
                          control.set('filterType', md7FilterTypeValue(position))
                        }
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
        </>
      )}
    </section>
  )
}
