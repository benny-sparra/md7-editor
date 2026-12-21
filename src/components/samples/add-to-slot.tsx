/** Puts a Library sample in a free slot of the active Set: the first, or one picked beside it. */
import { ListPlus } from 'lucide-react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'

import type { SlotsActions } from '@/hooks/use-slots'
import { Button, inputClass } from '@/components/ui/controls'

export function AddToSlot({
  sampleId,
  name,
  free,
  slotActions,
}: {
  sampleId: string
  name: string
  free: number[]
  slotActions: SlotsActions
}) {
  const { t } = useTranslation()
  const [slot, setSlot] = useState<number | null>(null)
  const [busy, setBusy] = useState(false)
  const chosen = slot !== null && free.includes(slot) ? slot : free[0]
  if (chosen === undefined) {
    return <p className="text-sm text-muted-foreground">{t('library.noFreeSlot')}</p>
  }
  return (
    <span className="flex items-center gap-1">
      <Button
        icon={<ListPlus size={14} aria-hidden />}
        onClick={() => {
          if (busy) return
          setBusy(true)
          void slotActions.assignSample(chosen, sampleId).finally(() => setBusy(false))
        }}
      >
        {t('library.addToSlot')}
      </Button>
      <select
        aria-label={t('library.slotFor', { name })}
        className={inputClass}
        value={chosen}
        onChange={(event) => setSlot(Number(event.target.value))}
      >
        {free.map((value) => (
          <option key={value} value={value}>
            {value}
          </option>
        ))}
      </select>
    </span>
  )
}
