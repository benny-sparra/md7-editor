import { useTranslation } from 'react-i18next'

import { InfoTip } from '@/components/ui/info-tip'
import { MODES_USING, type DeviceData } from '@/lib/device/modes'
import { cn } from '@/lib/utils'

/**
 * Which MD-7 modes use `data`, so an edit can be found on the hardware: one quiet line, or for
 * the sample slots an info icon holding it.
 */
export function ModeSignpost({ data, className }: { data: DeviceData; className?: string }) {
  const { t, i18n } = useTranslation()
  const names = MODES_USING[data].map((mode) => t(`deviceModes.name.${mode}`))
  const modes = new Intl.ListFormat(i18n.language, { type: 'conjunction' }).format(names)
  const text = t(`deviceModes.usedIn.${data}`, { modes })
  if (data === 'slots')
    return (
      <InfoTip hover label={t('deviceModes.slotsInfo')} className={cn('shrink-0', className)}>
        {text}
      </InfoTip>
    )
  return <p className={cn('text-sm text-muted-foreground', className)}>{text}</p>
}
