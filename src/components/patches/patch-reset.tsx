/**
 * For the bar over a patch's settings, once it's the user's own version: a note on where that is
 * kept, and Reset, which asks first.
 */
import { RotateCcw } from 'lucide-react'
import { useState, type RefObject } from 'react'
import { useTranslation } from 'react-i18next'

import { ConfirmDialog } from '@/components/ui/confirm-dialog'
import { Button } from '@/components/ui/controls'
import { InfoTip } from '@/components/ui/info-tip'

export function PatchReset({
  name,
  edited,
  onReset,
  panel,
}: {
  name: string
  edited: boolean
  onReset: () => void
  /** The settings, focused after a reset as the button that asked for it is gone. */
  panel: RefObject<HTMLElement | null>
}) {
  const { t } = useTranslation()
  const [resetting, setResetting] = useState(false)
  return (
    <>
      {edited && (
        <>
          <InfoTip hover label={t('patches.yours.about', { name })}>
            {t('patches.yours.edited')}
          </InfoTip>
          <Button icon={<RotateCcw size={14} aria-hidden />} onClick={() => setResetting(true)}>
            {t('patches.yours.reset')}
          </Button>
        </>
      )}
      <ConfirmDialog
        open={resetting}
        title={t('patches.yours.resetTitle', { name })}
        confirmLabel={t('patches.yours.reset')}
        closeLabel={t('common.close')}
        onCancel={() => setResetting(false)}
        onConfirm={() => {
          setResetting(false)
          onReset()
          // After the dialog has closed and tried to hand focus back.
          requestAnimationFrame(() => panel.current?.focus())
        }}
      >
        {t('patches.yours.resetBody')}
      </ConfirmDialog>
    </>
  )
}
