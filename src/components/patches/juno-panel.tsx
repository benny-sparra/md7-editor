/**
 * A Juno-106 factory patch's settings, laid out like the synth's front panel (ref 08 §1). Read
 * only for now: the values are the patch's source data, shown in the units the MD-7 plays.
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

const itemClass = 'flex w-16 flex-col items-center gap-1 text-center'
const controlHeight = 'h-20'

/** A fader: the track with its cap at the slider's position. Decoration only. */
function Fader({ raw }: { raw: number }) {
  return (
    <div aria-hidden className={cn('relative w-4', controlHeight)}>
      <div className="absolute inset-y-0 left-1/2 w-1 -translate-x-1/2 rounded-full bg-well ring-1 ring-border-strong" />
      <div
        className="absolute left-0 h-1.5 w-4 translate-y-1/2 rounded-xs bg-glow"
        style={{ bottom: `${(raw / JUNO_SLIDER_MAX) * 100}%` }}
      />
    </div>
  )
}

function Slider({ control }: { control: JunoSliderView }) {
  const { t, i18n } = useTranslation()
  return (
    <li className={itemClass} data-control={control.id}>
      <Fader raw={control.raw} />
      <span className="text-xs leading-tight text-heading">{tKey(t, control.labelKey)}</span>
      <span className="font-mono text-xs text-muted-foreground">
        {paramValue(t, control.display, i18n.language)}
      </span>
    </li>
  )
}

/** A switch: its positions, the selected one filled. Readers hear the selected one, by name. */
function Switch({ control }: { control: JunoSwitchView }) {
  const { t } = useTranslation()
  const labels = control.options.map((key) => tKey(t, key))
  return (
    <li className={itemClass} data-control={control.id}>
      <div aria-hidden className={cn('flex flex-col justify-center gap-1', controlHeight)}>
        {labels.map((label, index) => {
          const on = index === control.position
          return (
            <div
              key={label}
              className={cn(
                'flex items-center gap-1.5 font-mono text-xs',
                on ? 'text-heading' : 'text-muted-foreground',
              )}
            >
              <span
                className={cn(
                  'size-2 rounded-full border',
                  on ? 'border-glow bg-glow' : 'border-field-edge',
                )}
              />
              {label}
            </div>
          )
        })}
      </div>
      <span className="text-xs leading-tight text-heading">{tKey(t, control.labelKey)}</span>
      <span className="sr-only">{labels[control.position]}</span>
    </li>
  )
}

function Section({ section }: { section: JunoSectionView }) {
  const { t } = useTranslation()
  const headingId = useId()
  return (
    <div
      role="group"
      aria-labelledby={headingId}
      className="flex flex-col gap-2 border border-border bg-background p-2"
    >
      <h3
        id={headingId}
        className="font-display text-[10px] tracking-[0.14em] text-muted-foreground uppercase"
      >
        {tKey(t, section.labelKey)}
      </h3>
      <ul className="flex gap-1">
        {section.controls.map((control) =>
          control.kind === 'slider' ? (
            <Slider key={control.id} control={control} />
          ) : (
            <Switch key={control.id} control={control} />
          ),
        )}
      </ul>
    </div>
  )
}

export function JunoPanel({ index, name }: { index: number; name: string }) {
  const { t } = useTranslation()
  const sections = useMemo(() => junoPanel(junoFactoryPatch(index)), [index])
  return (
    <section aria-label={t('patches.juno.panel', { name })} className="flex flex-col gap-2">
      <p className="text-xs text-muted-foreground">{t('patches.juno.readOnly')}</p>
      <div className="flex flex-wrap gap-2">
        {sections.map((section) => (
          <Section key={section.id} section={section} />
        ))}
      </div>
    </section>
  )
}
