/** The MD-7's MIDI messages, newest first (docs/v1-spec.md §8). Shown in the footer's log dialog. */
import { useTranslation } from 'react-i18next'

import type { MidiLogEntry } from '@/lib/midi/midi-log'
import type { MidiEvent } from '@/lib/midi/parse'
import { noteName } from '@/components/messages'

/** How many log rows to draw; the store keeps more. */
const LOG_ROWS = 100

const hex = (bytes: readonly number[]) =>
  bytes.map((byte) => byte.toString(16).toUpperCase().padStart(2, '0')).join(' ')

function useDescribe() {
  const { t } = useTranslation()
  return (event: MidiEvent): string => {
    switch (event.type) {
      case 'note-on':
        return t('monitor.event.noteOn', { note: noteName(event.note), velocity: event.velocity })
      case 'note-off':
        return t('monitor.event.noteOff', { note: noteName(event.note) })
      case 'cc':
        return event.mirrorOf === undefined
          ? t('monitor.event.cc', { controller: event.controller, value: event.value })
          : t('monitor.event.mirror', { note: noteName(event.mirrorOf), value: event.value })
      case 'other':
        return t('monitor.event.other')
    }
  }
}

export function MidiLog({ log }: { log: MidiLogEntry[] }) {
  const { t } = useTranslation()
  const describe = useDescribe()
  if (log.length === 0) {
    return <p className="text-sm text-muted-foreground">{t('monitor.logEmpty')}</p>
  }
  return (
    // Takes focus so the arrow keys can scroll it: nothing inside does.
    <div
      role="region"
      aria-label={t('monitor.log')}
      // oxlint-disable-next-line jsx-a11y/no-noninteractive-tabindex
      tabIndex={0}
      className="max-h-[60vh] overflow-y-auto rounded-xs well"
    >
      <table className="w-full text-left text-sm">
        <caption className="sr-only">{t('monitor.log')}</caption>
        <thead className="sticky top-0 bg-raised text-xs text-muted-foreground">
          <tr>
            <th scope="col" className="px-3 py-1.5 font-medium">
              {t('monitor.col.channel')}
            </th>
            <th scope="col" className="px-3 py-1.5 font-medium">
              {t('monitor.col.message')}
            </th>
            <th scope="col" className="px-3 py-1.5 font-medium">
              {t('monitor.col.bytes')}
            </th>
          </tr>
        </thead>
        <tbody className="divide-y divide-border font-mono text-xs">
          {log
            .slice(-LOG_ROWS)
            .toReversed()
            .map(({ id, event }) => (
              <tr key={id}>
                <td className="px-3 py-1">{event.type === 'other' ? '—' : event.channel}</td>
                <td className="px-3 py-1 font-sans text-sm text-heading">{describe(event)}</td>
                <td className="px-3 py-1 whitespace-nowrap text-foreground">{hex(event.bytes)}</td>
              </tr>
            ))}
        </tbody>
      </table>
    </div>
  )
}
