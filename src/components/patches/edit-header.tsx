/**
 * Over an editable patch's settings: whether they are the factory's or the user's own version, and
 * Reset to factory, which asks first.
 */
import { RotateCcw } from 'lucide-react'
import { useState, type RefObject } from 'react'
import { useTranslation } from 'react-i18next'

import { ConfirmDialog } from '@/components/ui/confirm-dialog'
import { Button } from '@/components/ui/controls'

export function EditHeader({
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
    <div className="flex min-h-9 flex-wrap items-center justify-between gap-2">
      <p className="text-sm text-muted-foreground">
        {t(edited ? 'patches.yours.edited' : 'patches.yours.unedited')}
      </p>
      {edited && (
        <Button icon={<RotateCcw size={14} aria-hidden />} onClick={() => setResetting(true)}>
          {t('patches.yours.reset')}
        </Button>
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
    </div>
  )
}
