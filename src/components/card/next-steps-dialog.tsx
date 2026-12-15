/** What to do on the MD-7 once a set is on the card: it gives no sign of its own. */
import { useTranslation } from 'react-i18next'

import { Dialog } from '@/components/ui/dialog'

export function NextStepsDialog({
  setName,
  hasPads,
  viaDevice = false,
  onClose,
}: {
  setName: string
  /** False when no pad has a sample, so one has to be put on a pad on the device. */
  hasPads: boolean
  /** Sent over USB: the MD-7 has already read the card again, so there's nothing to eject. */
  viaDevice?: boolean
  onClose: () => void
}) {
  const { t } = useTranslation()
  const steps = [
    ...(viaDevice ? [] : ['eject', 'restart']),
    'mode',
    ...(hasPads ? [] : ['assign']),
    'play',
  ] as const
  return (
    <Dialog
      title={t('card.next.title')}
      initialFocus="close"
      onClose={onClose}
      className="w-[min(30rem,calc(100vw-1rem))]"
    >
      <div className="flex flex-col gap-3 p-4 text-sm">
        <p className="text-heading">{t('card.apply.done', { set: setName })}</p>
        <ol className="flex list-decimal flex-col gap-2 pl-5">
          {steps.map((step) => (
            <li key={step}>{t(`card.next.${step as 'eject'}`)}</li>
          ))}
        </ol>
      </div>
    </Dialog>
  )
}
