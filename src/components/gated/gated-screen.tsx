/**
 * The Effects screen (docs/v1-spec.md §9), and the control the live screens share for what the
 * firmware can't do yet: built from `src/lib/params`, shown with its default and disabled.
 */
import { useId } from 'react'
import { useTranslation } from 'react-i18next'

import { EFFECTS_PARAMS } from '@/lib/params/definitions'
import type { ParamDef } from '@/lib/params/types'
import { paramValue, tKey } from '@/components/messages'
import { Panel, inputClass } from '@/components/ui/controls'
import { Knob } from '@/components/ui/knob'
import { FirmwareNote } from './firmware-note'

export function GatedControl({ def, noteId }: { def: ParamDef; noteId: string }) {
  const { t, i18n } = useTranslation()
  const id = useId()
  const label = tKey(t, def.labelKey)
  const requiresId = `${id}-requires`
  const describedBy = `${noteId} ${requiresId}`
  const value = paramValue(t, def.format(def.default), i18n.language)

  const heading = (
    <div className="flex items-baseline justify-between gap-2">
      <label htmlFor={id} className="text-heading">
        {label}
      </label>
      <output htmlFor={id} className="font-mono text-xs">
        {value}
      </output>
    </div>
  )

  return (
    <div className="flex flex-col gap-1 border border-border bg-background p-3 text-sm">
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
        <div className="flex items-center gap-3">
          <Knob
            id={id}
            disabled
            aria-describedby={describedBy}
            aria-valuetext={value}
            min={def.min}
            max={def.max}
            value={def.default}
          />
          <div className="min-w-0 flex-1">{heading}</div>
        </div>
      )}
      <p id={requiresId} className="text-xs text-muted-foreground">
        {t('firmware.requiresPrefix')}{' '}
        {def.requires.map((need) => t(`firmware.requires.${need}`)).join(', ')}
      </p>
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
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {EFFECTS_PARAMS.map((def) => (
            <GatedControl key={def.id} def={def} noteId={noteId} />
          ))}
        </div>
      </Panel>
    </div>
  )
}
