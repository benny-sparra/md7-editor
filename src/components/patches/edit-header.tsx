/**
 * Over an editable patch's settings: whether they are as they started or the user's own version,
 * and Reset, which asks first.
 */
import { RotateCcw } from 'lucide-react'
import { useState, type RefObject } from 'react'
import { useTranslation } from 'react-i18next'

import { ConfirmDialog } from '@/components/ui/confirm-dialog'
import { Button } from '@/components/ui/controls'

export function EditHeader({
  name,
  copied = false,
  edited,
  onReset,
  panel,
}: {
  name: string
  /** A patch copied from a library, which resets to the copy rather than to a factory patch. */
  copied?: boolean
  edited: boolean
  onReset: () => void
  /** The settings, focused after a reset as the button that asked for it is gone. */
  panel: RefObject<HTMLElement | null>
}) {
  const { t } = useTranslation()
  const [resetting, setResetting] = useState(false)
  const words = copied ? 'patches.mine.settings' : 'patches.yours'
  return (
    <div className="flex min-h-9 flex-wrap items-center justify-between gap-2">
      <p className="text-sm text-muted-foreground">
        {t(`${words}.${edited ? 'edited' : 'unedited'}`)}
      </p>
      {edited && (
        <Button icon={<RotateCcw size={14} aria-hidden />} onClick={() => setResetting(true)}>
          {t(`${words}.reset`)}
        </Button>
      )}
      <ConfirmDialog
        open={resetting}
        title={t(`${words}.resetTitle`, { name })}
        confirmLabel={t(`${words}.reset`)}
        closeLabel={t('common.close')}
        onCancel={() => setResetting(false)}
        onConfirm={() => {
          setResetting(false)
          onReset()
          // After the dialog has closed and tried to hand focus back.
          requestAnimationFrame(() => panel.current?.focus())
        }}
      >
        {t(`${words}.resetBody`)}
      </ConfirmDialog>
    </div>
  )
}
