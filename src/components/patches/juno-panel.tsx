/**
 * A Juno-106 patch's settings, laid out like the synth's front panel (ref 08 §1) with the site's
 * rotaries for its sliders and values in the units the MD-7 plays. A change is saved as the user's
 * own version of the patch, which Play then plays; the factory patch is kept, and Reset goes back
 * to it.
 */
import { RotateCcw } from 'lucide-react'
import { useId, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import { useTranslation } from 'react-i18next'

import { junoFactoryPatch, type JunoPatch } from '@/lib/patches/juno'
import {
  JUNO_SLIDER_MAX,
  junoPanel,
  setJunoSwitch,
  type JunoSectionView,
  type JunoSliderView,
  type JunoSwitchView,
} from '@/lib/patches/juno-view'
import { cn } from '@/lib/utils'
import { paramValue, tKey } from '@/components/messages'
import { ConfirmDialog } from '@/components/ui/confirm-dialog'
import { Button } from '@/components/ui/controls'
import { PanelGroup, PanelKnob, controlHeight, itemClass } from './panel-group'

/** A slider, turned to the site's rotary. */
function Slider({
  control,
  onChange,
}: {
  control: JunoSliderView
  onChange: (value: number) => void
}) {
  const { t, i18n } = useTranslation()
  return (
    <PanelKnob
      control={control.id}
      label={tKey(t, control.labelKey)}
      value={control.raw}
      min={0}
      max={JUNO_SLIDER_MAX}
      valueText={paramValue(t, control.display, i18n.language)}
      onChange={onChange}
    />
  )
}

/**
 * A switch as a small rocker standing on end: its positions in a well, the selected one on a key
 * cap. They're radio buttons, so the switch is one tab stop moved with the arrow keys; Home and
 * End go to the first and last. Four positions stand two by two.
 */
function Switch({
  control,
  onSelect,
}: {
  control: JunoSwitchView
  onSelect: (position: number) => void
}) {
  const { t } = useTranslation()
  const name = useId()
  const labelId = useId()
  const inputs = useRef<(HTMLInputElement | null)[]>([])
  const labels = control.options.map((key) => tKey(t, key))

  const jump = (event: KeyboardEvent) => {
    const to = { Home: 0, End: labels.length - 1 }[event.key]
    if (to === undefined) return
    event.preventDefault()
    inputs.current[to]?.focus()
    onSelect(to)
  }

  return (
    <li className={itemClass} data-control={control.id}>
      <div
        role="radiogroup"
        aria-labelledby={labelId}
        className={cn('flex items-center', controlHeight)}
      >
        <div
          className={cn(
            'rounded-sm border border-field-edge bg-well p-0.5',
            labels.length > 3 ? 'grid grid-cols-2' : 'flex flex-col',
          )}
        >
          {labels.map((label, index) => (
            <label
              key={label}
              className={cn(
                'relative flex h-6 min-w-7 cursor-pointer items-center justify-center rounded-xs px-2 font-display text-[10px] leading-tight font-semibold tracking-[0.12em] whitespace-nowrap uppercase has-focus-visible:outline-2 has-focus-visible:outline-glow',
                index === control.position
                  ? 'bg-key text-key-ink shadow-[inset_0_-2px_0_var(--color-key-edge)]'
                  : 'text-muted-foreground hover:text-heading',
              )}
            >
              <input
                ref={(element) => {
                  inputs.current[index] = element
                }}
                type="radio"
                name={name}
                checked={index === control.position}
                onChange={() => onSelect(index)}
                onKeyDown={jump}
                className="sr-only"
              />
              {label}
            </label>
          ))}
        </div>
      </div>
      <span id={labelId} className="text-xs leading-tight text-heading">
        {tKey(t, control.labelKey)}
      </span>
    </li>
  )
}

function Section({
  section,
  patch,
  onChange,
}: {
  section: JunoSectionView
  patch: JunoPatch
  onChange: (patch: JunoPatch) => void
}) {
  const { t } = useTranslation()
  return (
    <PanelGroup title={tKey(t, section.labelKey)}>
      <ul className="flex gap-2">
        {section.controls.map((control) =>
          control.kind === 'slider' ? (
            <Slider
              key={control.id}
              control={control}
              onChange={(value) => onChange({ ...patch, [control.id]: value })}
            />
          ) : (
            <Switch
              key={control.id}
              control={control}
              onSelect={(position) => onChange(setJunoSwitch(patch, control.id, position))}
            />
          ),
        )}
      </ul>
    </PanelGroup>
  )
}

export function JunoPanel({
  index,
  name,
  edit,
  onChange,
}: {
  index: number
  name: string
  /** The user's version of the patch, or null while it's as the factory made it. */
  edit: JunoPatch | null
  /** A changed patch to save, or null to go back to the factory's. */
  onChange: (patch: JunoPatch | null) => void
}) {
  const { t } = useTranslation()
  const patch = useMemo(() => edit ?? junoFactoryPatch(index), [edit, index])
  const sections = useMemo(() => junoPanel(patch), [patch])
  const [resetting, setResetting] = useState(false)
  const panel = useRef<HTMLElement>(null)
  return (
    <section
      ref={panel}
      // Focused after a reset, as the button that asked for it is gone.
      tabIndex={-1}
      aria-label={t('patches.settingsOf', { name })}
      className="flex flex-col gap-2"
    >
      <div className="flex min-h-9 flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-muted-foreground">
          {t(edit ? 'patches.juno.edited' : 'patches.juno.unedited')}
        </p>
        {edit && (
          <Button icon={<RotateCcw size={14} aria-hidden />} onClick={() => setResetting(true)}>
            {t('patches.juno.reset')}
          </Button>
        )}
      </div>
      <div className="flex flex-wrap gap-2">
        {sections.map((section) => (
          <Section key={section.id} section={section} patch={patch} onChange={onChange} />
        ))}
      </div>
      <ConfirmDialog
        open={resetting}
        title={t('patches.juno.resetTitle', { name })}
        confirmLabel={t('patches.juno.reset')}
        closeLabel={t('common.close')}
        onCancel={() => setResetting(false)}
        onConfirm={() => {
          setResetting(false)
          onChange(null)
          // After the dialog has closed and tried to hand focus back.
          requestAnimationFrame(() => panel.current?.focus())
        }}
      >
        {t('patches.juno.resetBody')}
      </ConfirmDialog>
    </section>
  )
}
