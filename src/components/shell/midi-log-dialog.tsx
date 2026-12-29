/** The MIDI message log, opened from the footer as a modal dialog. */
import { Download } from 'lucide-react'
import { useSyncExternalStore } from 'react'
import { useTranslation } from 'react-i18next'

import { useDevice } from '@/lib/device/device-provider'
import { captureFileName, captureJson } from '@/lib/midi/capture'
import type { MidiLogEntry, MidiLogStore } from '@/lib/midi/midi-log'
import { MidiLog } from '@/components/monitor/midi-log'
import { Button } from '@/components/ui/controls'
import { Dialog } from '@/components/ui/dialog'

// A closed dialog doesn't follow the log.
const NO_ENTRIES: MidiLogEntry[] = []
const noEntries = () => NO_ENTRIES
const noSubscription = () => () => {}

export function MidiLogDialog({
  open,
  log: store,
  input,
  onClose,
}: {
  open: boolean
  log: MidiLogStore
  /** The name of the MIDI input the log came from, recorded in a saved capture. */
  input: string
  onClose: () => void
}) {
  const { t } = useTranslation()
  const device = useDevice()
  const log = useSyncExternalStore(
    open ? store.subscribe : noSubscription,
    open ? store.entries : noEntries,
    noEntries,
  )

  return (
    <Dialog
      open={open}
      title={t('monitor.log')}
      aside={
        <span className="text-xs text-chrome-ink-muted">
          {t('footer.logCount', { count: log.length })}
        </span>
      }
      onClose={onClose}
      className="w-[min(44rem,calc(100vw-1rem))]"
      footer={
        log.length > 0 && (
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
        )
      }
    >
      <div className="p-4">{open && <MidiLog log={log} />}</div>
    </Dialog>
  )
}
