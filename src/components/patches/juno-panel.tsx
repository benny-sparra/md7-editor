/**
 * A Juno-106 factory patch's settings, laid out like the synth's front panel (ref 08 §1) with the
 * site's rotaries for its sliders. Read only for now: the values are the patch's source data, shown
 * in the units the MD-7 plays.
 */
import { useId, useMemo } from 'react'
import { useTranslation } from 'react-i18next'

import { junoFactoryPatch } from '@/lib/patches/juno'
import {
  JUNO_SLIDER_MAX,
  junoPanel,
  type JunoSectionView,
  type JunoSliderView,
  type JunoSwitchView,
} from '@/lib/patches/juno-view'
import { cn } from '@/lib/utils'
import { paramValue, tKey } from '@/components/messages'
import { PanelGroup, PanelKnob, controlHeight, itemClass } from './panel-group'

/** A slider, turned to the site's rotary. */
function Slider({ control, describedBy }: { control: JunoSliderView; describedBy: string }) {
  const { t, i18n } = useTranslation()
  return (
    <PanelKnob
      control={control.id}
      label={tKey(t, control.labelKey)}
      value={control.raw}
      min={0}
      max={JUNO_SLIDER_MAX}
      valueText={paramValue(t, control.display, i18n.language)}
      describedBy={describedBy}
    />
  )
}

/**
 * A switch as a small rocker standing on end: its positions in a well, the selected one on a key
 * cap. Readers hear the selected one, by name.
 */
function Switch({ control }: { control: JunoSwitchView }) {
  const { t } = useTranslation()
  const labels = control.options.map((key) => tKey(t, key))
  return (
    <li className={itemClass} data-control={control.id}>
      <div aria-hidden className={cn('flex items-center', controlHeight)}>
        <div className="flex flex-col rounded-sm border border-raised bg-well p-0.5">
          {labels.map((label, index) => (
            <span
              key={label}
              className={cn(
                'rounded-xs px-2 py-0.5 font-display text-[10px] leading-tight font-semibold tracking-[0.12em] whitespace-nowrap uppercase',
                index === control.position
                  ? 'bg-key text-key-ink shadow-[inset_0_-2px_0_var(--color-key-edge)]'
                  : 'text-muted-foreground',
              )}
            >
              {label}
            </span>
          ))}
        </div>
      </div>
      <span className="text-xs leading-tight text-heading">{tKey(t, control.labelKey)}</span>
      <span className="sr-only">{labels[control.position]}</span>
    </li>
  )
}

function Section({ section, describedBy }: { section: JunoSectionView; describedBy: string }) {
  const { t } = useTranslation()
  return (
    <PanelGroup title={tKey(t, section.labelKey)}>
      <ul className="flex gap-2">
        {section.controls.map((control) =>
          control.kind === 'slider' ? (
            <Slider key={control.id} control={control} describedBy={describedBy} />
          ) : (
            <Switch key={control.id} control={control} />
          ),
        )}
      </ul>
    </PanelGroup>
  )
}

export function JunoPanel({ index, name }: { index: number; name: string }) {
  const { t } = useTranslation()
  const noteId = useId()
  const sections = useMemo(() => junoPanel(junoFactoryPatch(index)), [index])
  return (
    <section aria-label={t('patches.settingsOf', { name })} className="flex flex-col gap-2">
      {/* Not shown: it tells screen readers why the sliders are disabled. */}
      <p id={noteId} hidden>
        {t('patches.juno.readOnly')}
      </p>
      <div className="flex flex-wrap gap-2">
        {sections.map((section) => (
          <Section key={section.id} section={section} describedBy={noteId} />
        ))}
      </div>
    </section>
  )
}
