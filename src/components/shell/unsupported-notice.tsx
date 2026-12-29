import { TriangleAlert } from 'lucide-react'
import { useTranslation } from 'react-i18next'

import { useDevice } from '@/lib/device/device-provider'
import { Notice } from '@/components/ui/controls'

/** Chromium first (docs/plan/README.md §2): say plainly what this browser can't do. */
export function UnsupportedNotice() {
  const { t } = useTranslation()
  const { cardSupport } = useDevice()
  if (cardSupport.picker) return null
  return (
    <div data-unsupported className="mx-auto w-full max-w-6xl px-4 pt-4">
      <Notice
        id="card-unsupported"
        tone="warning"
        role="alert"
        icon={<TriangleAlert size={16} aria-hidden />}
      >
        <p className="text-heading">{t('unsupported.title')}</p>
        <p>{t('unsupported.body')}</p>
      </Notice>
    </div>
  )
}
