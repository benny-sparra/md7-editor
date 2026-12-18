/**
 * The Effects screen (docs/v1-spec.md §9), and the control the live screens share for what the
 * firmware can't do yet: built from `src/lib/params`, shown with its default and disabled.
 */
import { useId } from 'react'
import { useTranslation } from 'react-i18next'

import { EFFECTS_PARAMS, isToggle } from '@/lib/params/definitions'
import type { ParamDef } from '@/lib/params/types'
import { paramValue, tKey } from '@/components/messages'
import { cn } from '@/lib/utils'
import { Panel, inputClass } from '@/components/ui/controls'
import { Knob } from '@/components/ui/knob'
import { LampButton } from '@/components/ui/lamp-button'
import { FirmwareNote } from './firmware-note'

export function GatedControl({
  def,
  noteId,
  bare,
}: {
  def: ParamDef
  noteId: string
  /** No box around it: the panel's spacing sets it apart. */
  bare?: boolean
}) {
  const { t, i18n } = useTranslation()
  const id = useId()
  const label = tKey(t, def.labelKey)
  const requiresId = `${id}-requires`
  const describedBy = `${noteId} ${requiresId}`
  const value = paramValue(t, def.format(def.default), i18n.language)

  // The firmware note above says it once; this is what the control's description reads.
  const requiresNote = (
    <p id={requiresId} className="sr-only">
      {t('firmware.requiresPrefix')}{' '}
      {def.requires.map((need) => t(`firmware.requires.${need}`)).join(', ')}
    </p>
  )

  if (isToggle(def)) {
    return (
      <div
        className={cn('opacity-70', !bare && 'rounded-sm border border-border bg-background p-3')}
      >
        <LampButton
          label={label}
          on={undefined}
          aria-describedby={describedBy}
          onToggle={() => {}}
        />
        {requiresNote}
      </div>
    )
  }

  const heading = (
    <label htmlFor={id} className="text-heading">
      {label}
    </label>
  )

  return (
    <div
      className={cn(
        'flex flex-col gap-2 text-sm opacity-70',
        bare ? undefined : 'rounded-sm border border-border bg-background p-3',
        def.options
          ? bare
            ? 'min-w-40 flex-1'
            : 'col-span-2 self-start'
          : bare
            ? 'w-24 items-center text-center'
            : 'items-center text-center',
      )}
    >
      {def.options ? (
        <>
          {heading}
          <select
            id={id}
            disabled
            aria-describedby={describedBy}
            className={inputClass}
            value={def.default}
          >
            {def.options.map((key, index) => (
              <option key={key} value={def.min + index}>
                {tKey(t, key)}
              </option>
            ))}
          </select>
        </>
      ) : (
        <>
          {heading}
          <Knob
            id={id}
            size={64}
            disabled
            aria-describedby={describedBy}
            aria-valuetext={value}
            min={def.min}
            max={def.max}
            value={def.default}
          />
          <output htmlFor={id} className="font-mono text-sm">
            {value}
          </output>
        </>
      )}
      {requiresNote}
    </div>
  )
}

export function GatedScreen() {
  const { t } = useTranslation()
  const noteId = useId()
  return (
    <div className="flex flex-col gap-4">
      <h2 className="sr-only">{t('gated.effects.title')}</h2>
      <FirmwareNote id={noteId}>{t('gated.effects.body')}</FirmwareNote>
      <Panel>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-6">
          {EFFECTS_PARAMS.map((def) => (
            <GatedControl key={def.id} def={def} noteId={noteId} />
          ))}
        </div>
      </Panel>
    </div>
  )
}
