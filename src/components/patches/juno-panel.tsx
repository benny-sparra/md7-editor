/**
 * A Juno-106 patch's settings, laid out like the synth's front panel (ref 08 §1): faders under
 * outlined sections, in the colours the MD-7's screen gives the same settings, with values in the
 * units the MD-7 plays. A change is saved as the user's
 * own version of the patch, which Play then plays; the factory patch is kept, and Reset goes back
 * to it.
 */
import { useMemo, useRef } from 'react'
import { useTranslation } from 'react-i18next'

import { junoFactoryPatch, type JunoPatch } from '@/lib/patches/juno'
import {
  JUNO_SLIDER_MAX,
  junoEnvelopeAt,
  junoEnvelopePath,
  junoEnvelopePoints,
  junoPanel,
  setJunoSwitch,
  type JunoSectionView,
  type JunoSliderView,
} from '@/lib/patches/juno-view'
import { paramValue, tKey } from '@/components/messages'
import { EditHeader } from './edit-header'
import { EnvelopeGraph } from './envelope-graph'
import {
  PanelFader,
  PanelGroup,
  PanelLamp,
  PanelSwitch,
  panelClass,
  panelRowClass,
  type Dial,
} from './panel-group'

const SECTION_DIALS: Record<JunoSectionView['id'], Dial> = {
  lfo: 'mod',
  dco: 'bend',
  hpf: 'type',
  vcf: 'filter',
  vca: 'keyboard',
  env: 'envelope',
  chorus: 'vibrato',
}
/** Controls the MD-7 colours by what they do rather than where they sit. */
const CONTROL_DIALS: Partial<Record<string, Dial>> = {
  dcoLfo: 'mod',
  vcfRes: 'resonance',
  vcfEnvPolarity: 'envelope',
  vcfEnv: 'envelope',
  vcfLfo: 'mod',
  vcfKbd: 'keyboard',
  envAttack: 'attack',
  envDecay: 'decay',
  envSustain: 'sustain',
  envRelease: 'release',
}
/** The sections on the panel's first row; the rest go on its second. */
const FIRST_ROW = 3

function Slider({
  control,
  onChange,
}: {
  control: JunoSliderView
  onChange: (value: number) => void
}) {
  const { t, i18n } = useTranslation()
  return (
    <PanelFader
      control={control.id}
      dial={CONTROL_DIALS[control.id]}
      label={tKey(t, control.labelKey)}
      value={control.raw}
      min={0}
      max={JUNO_SLIDER_MAX}
      valueText={paramValue(t, control.display, i18n.language)}
      onChange={onChange}
    />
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
    <PanelGroup
      title={tKey(t, section.labelKey)}
      dial={SECTION_DIALS[section.id]}
      // Wider sections take more of the row's spare width, so the controls stay evenly spread.
      style={{ flexGrow: section.controls.length }}
    >
      <div className="flex flex-wrap items-center gap-2">
        {section.id === 'env' && (
          <div className="min-w-24 flex-1">
            <EnvelopeGraph
              path={junoEnvelopePath(patch)}
              points={junoEnvelopePoints(patch)}
              onDrag={(point, x, y) =>
                onChange({ ...patch, ...junoEnvelopeAt(patch, point, x, y) })
              }
            />
          </div>
        )}
        <ul className="flex grow flex-wrap justify-around gap-y-3">
          {section.controls.map((control) =>
            control.kind === 'slider' ? (
              <Slider
                key={control.id}
                control={control}
                onChange={(value) => onChange({ ...patch, [control.id]: value })}
              />
            ) : control.id === 'pulse' || control.id === 'saw' ? (
              <PanelLamp
                key={control.id}
                control={control.id}
                label={tKey(t, control.labelKey)}
                on={control.position === 1}
                onChange={(on) => onChange(setJunoSwitch(patch, control.id, on ? 1 : 0))}
              />
            ) : (
              <PanelSwitch
                key={control.id}
                control={control.id}
                dial={CONTROL_DIALS[control.id]}
                label={tKey(t, control.labelKey)}
                options={control.options.map((key) => tKey(t, key))}
                position={control.position}
                onSelect={(position) => onChange(setJunoSwitch(patch, control.id, position))}
              />
            ),
          )}
        </ul>
      </div>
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
  const panel = useRef<HTMLElement>(null)
  return (
    <section
      ref={panel}
      // Focused after a reset, as the button that asked for it is gone.
      tabIndex={-1}
      aria-label={t('patches.settingsOf', { name })}
      className="flex flex-col gap-2"
    >
      <EditHeader name={name} edited={edit !== null} onReset={() => onChange(null)} panel={panel} />
      <div data-panel="juno" className={panelClass}>
        {[sections.slice(0, FIRST_ROW), sections.slice(FIRST_ROW)].map((row) => (
          <div key={row[0].id} className={panelRowClass}>
            {row.map((section) => (
              <Section key={section.id} section={section} patch={patch} onChange={onChange} />
            ))}
          </div>
        ))}
      </div>
    </section>
  )
}
