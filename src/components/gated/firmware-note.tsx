import { ExternalLink, Lock } from 'lucide-react'
import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'

import { Notice } from '@/components/ui/controls'

/** The upstream issue asking for a way to drive the MD-7 remotely (docs/v1-spec.md §9). */
export const FIRMWARE_ISSUE_URL = 'https://github.com/moriarty486/md7_sound_engine_amy/issues/1'

/** "Needs firmware update", linking upstream. Disabled controls point at its `id`. */
export function FirmwareNote({ id, children }: { id: string; children?: ReactNode }) {
  const { t } = useTranslation()
  return (
    <Notice id={id} tone="accent" role="note" icon={<Lock size={16} aria-hidden />}>
      <p className="text-heading">{t('firmware.needed')}</p>
      <p>{children ?? t('firmware.body')}</p>
      <a
        href={FIRMWARE_ISSUE_URL}
        target="_blank"
        rel="noreferrer"
        className="inline-flex items-center gap-1 text-surface-foreground underline"
      >
        {t('firmware.link')}
        <ExternalLink size={12} aria-hidden />
        <span className="sr-only">{t('common.newTab')}</span>
      </a>
    </Notice>
  )
}
