/** The MIDI message log, opened from the footer as a modal dialog. */
import { Download, X } from 'lucide-react'
import { useEffect, useId, useRef } from 'react'
import { useTranslation } from 'react-i18next'

import type { MonitorState } from '@/hooks/use-monitor'
import { useDevice } from '@/lib/device/device-provider'
import { captureFileName, captureJson } from '@/lib/midi/capture'
import { MidiLog } from '@/components/monitor/midi-log'
import { Button } from '@/components/ui/controls'

export function MidiLogDialog({
  open,
  log,
  input,
  onClose,
}: {
  open: boolean
  log: MonitorState['monitor']['log']
  /** The name of the MIDI input the log came from, recorded in a saved capture. */
  input: string
  onClose: () => void
}) {
  const { t } = useTranslation()
  const device = useDevice()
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
      {log.length > 0 && (
        <div className="flex items-center justify-end gap-2 border-t border-border px-4 py-3">
          <Button
            icon={<Download size={16} aria-hidden />}
            onClick={() => {
              const savedAt = new Date()
              const json = captureJson(
                log.map(({ event }) => event),
                input,
                savedAt,
              )
              device.download(
                new TextEncoder().encode(json),
                captureFileName(savedAt),
                'application/json',
              )
            }}
          >
            {t('monitor.saveLog')}
          </Button>
        </div>
      )}
    </dialog>
  )
}
