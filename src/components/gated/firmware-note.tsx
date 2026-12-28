import { ExternalLink, Lock } from 'lucide-react'
import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'

import { Notice } from '@/components/ui/controls'

/** Mach Devices' own updater, which flashes the released firmware from the browser. */
const FIRMWARE_UPDATER_URL = 'https://machdevices.com/pages/firmware-update'

/** Where to update an MD-7. Only for what the released firmware can do, so updating helps. */
export function FirmwareUpdateLink() {
  const { t } = useTranslation()
  return (
    <a
      href={FIRMWARE_UPDATER_URL}
      target="_blank"
      rel="noreferrer"
      className="text-surface-foreground underline"
    >
      {t('firmware.update')}
      {/* The no-break space keeps the icon beside the last word when the link wraps. */}
      {'\u00a0'}
      <ExternalLink size={12} aria-hidden className="inline align-baseline" />
      <span className="sr-only">{t('common.newTab')}</span>
    </a>
  )
}

/**
 * "Needs firmware update", for what no released firmware can do yet, so it has no link to the
 * updater. Disabled controls point at its `id`.
 */
export function FirmwareNote({ id, children }: { id: string; children?: ReactNode }) {
  const { t } = useTranslation()
  return (
    <Notice id={id} tone="accent" role="note" icon={<Lock size={16} aria-hidden />}>
      <p className="text-heading">{t('firmware.needed')}</p>
      <p>{children ?? t('firmware.body')}</p>
    </Notice>
  )
}
