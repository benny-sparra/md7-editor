/** The MIDI message log, opened from the footer as a modal dialog. */
import { X } from 'lucide-react'
import { useEffect, useId, useRef } from 'react'
import { useTranslation } from 'react-i18next'

import type { MonitorState } from '@/hooks/use-monitor'
import { MidiLog } from '@/components/monitor/midi-log'
import { Button } from '@/components/ui/controls'

export function MidiLogDialog({
  open,
  log,
  onClose,
}: {
  open: boolean
  log: MonitorState['monitor']['log']
  onClose: () => void
}) {
  const { t } = useTranslation()
  const ref = useRef<HTMLDialogElement>(null)
  const titleId = useId()

  useEffect(() => {
    const dialog = ref.current
    if (!dialog) return
    if (open && !dialog.open) {
      if (dialog.showModal) dialog.showModal()
      else dialog.setAttribute('open', '')
    }
    if (!open && dialog.open) dialog.close?.()
  }, [open])

  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      onClose={onClose}
      className="m-auto w-[min(44rem,calc(100vw-1rem))] rounded-sm border border-black/60 bg-surface p-0 text-foreground shadow-[0_18px_40px_rgb(0_0_0/0.55)] backdrop:bg-black/60"
    >
      <div className="flex items-center gap-2 border-b border-border chrome py-1.5 pr-1.5 pl-4">
        <h2 id={titleId} className="text-base text-chrome-ink">
          {t('monitor.log')}
        </h2>
        <span className="text-xs text-chrome-ink-muted">
          {t('footer.logCount', { count: log.length })}
        </span>
        <Button
          variant="quietOnChrome"
          className="ml-auto px-1.5"
          aria-label={t('common.close')}
          icon={<X size={16} aria-hidden />}
          onClick={() => {
            ref.current?.close?.()
            onClose()
          }}
        />
      </div>
      <div className="p-4">{open && <MidiLog log={log} />}</div>
    </dialog>
  )
}
