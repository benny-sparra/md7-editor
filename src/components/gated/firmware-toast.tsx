import { useState } from 'react'
import { useTranslation } from 'react-i18next'

import { MINIMUM_FIRMWARE, useFirmwareCheck } from '@/hooks/use-firmware-check'
import type { MonitorState } from '@/hooks/use-monitor'
import { Toast } from '@/components/ui/toast'
import { FirmwareUpdateLink } from './firmware-note'

/**
 * Says so when the connected MD-7's firmware is too old for the editor, with where to update it.
 * Once dismissed it stays away until the page is next loaded.
 */
export function FirmwareToast({ monitor }: { monitor: MonitorState }) {
  const { t } = useTranslation()
  const outdated = useFirmwareCheck(monitor)
  const [dismissed, setDismissed] = useState(false)
  if (!outdated || dismissed) return null
  return (
    <Toast tone="warning" onDismiss={() => setDismissed(true)}>
      <p>{t('firmware.outdated', { version: MINIMUM_FIRMWARE })}</p>
      <p className="mt-1.5">
        <FirmwareUpdateLink />
      </p>
    </Toast>
  )
}
