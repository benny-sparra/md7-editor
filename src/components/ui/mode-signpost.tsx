import { useTranslation } from 'react-i18next'

import { MODES_USING, type DeviceData } from '@/lib/device/modes'
import { cn } from '@/lib/utils'

/** One quiet line saying which MD-7 modes use `data`, so an edit can be found on the hardware. */
export function ModeSignpost({ data, className }: { data: DeviceData; className?: string }) {
  const { t, i18n } = useTranslation()
  const names = MODES_USING[data].map((mode) => t(`deviceModes.name.${mode}`))
  const modes = new Intl.ListFormat(i18n.language, { type: 'conjunction' }).format(names)
  return (
    <p className={cn('text-sm text-muted-foreground', className)}>
      {t(`deviceModes.usedIn.${data}`, { modes })}
    </p>
  )
}
