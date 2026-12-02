/** Chooses what goes in a slot: a WAV already on the card, or a sample from the library. */
import { HardDrive, Library, X } from 'lucide-react'
import { useEffect, useId, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'

import type { CardController } from '@/hooks/use-card'
import type { SlotsActions } from '@/hooks/use-slots'
import type { SlotNumber } from '@/lib/card/types'
import type { LibrarySample } from '@/lib/workspace/types'
import { formatSeconds } from '@/components/format'
import { Button, Panel, inputClass } from '@/components/ui/controls'

interface SlotPickerProps {
  card: CardController
  slot: SlotNumber
  replacing: boolean
  samples: LibrarySample[]
  actions: SlotsActions
  onDone: () => void
}

export function SlotPicker({ card, slot, replacing, samples, actions, onDone }: SlotPickerProps) {
  const { t, i18n } = useTranslation()
  const headingId = useId()
  const [filter, setFilter] = useState('')
  const [busy, setBusy] = useState(false)
  const filterRef = useRef<HTMLInputElement>(null)
  useEffect(() => filterRef.current?.focus(), [])

  const match = (text: string) => text.toLowerCase().includes(filter.toLowerCase())
  const wavs = card.state.entries.filter(
    (entry) =>
      entry.kind === 'file' &&
      /\.wav$/i.test(entry.path) &&
      !entry.path.split('/').some((part) => part.startsWith('.')) &&
      match(entry.path),
  )
  const library = samples.filter((sample) => match(sample.name))

  const run = async (assign: () => Promise<boolean>) => {
    setBusy(true)
    const ok = await assign()
    setBusy(false)
    if (ok) onDone()
  }

  return (
    <Panel
      title={replacing ? t('picker.replaceTitle', { slot }) : t('picker.assignTitle', { slot })}
      labelledBy={headingId}
      actions={
        <Button variant="quiet" icon={<X size={16} aria-hidden />} onClick={onDone}>
          {t('common.cancel')}
        </Button>
      }
    >
      {replacing && <p className="mb-2 text-sm">{t('picker.replaceHint')}</p>}
      <input
        ref={filterRef}
        type="search"
        aria-label={t('picker.filter')}
        placeholder={t('picker.filter')}
        className={`${inputClass} mb-3 w-full`}
        value={filter}
        onChange={(event) => setFilter(event.target.value)}
      />
      <div className="grid gap-4 md:grid-cols-2">
        <section aria-labelledby={`${headingId}-library`}>
          <h3 id={`${headingId}-library`} className="mb-1 flex items-center gap-2 text-base">
            <Library size={16} aria-hidden />
            {t('picker.library')}
          </h3>
          {library.length === 0 ? (
            <p className="text-sm text-muted-foreground">{t('picker.libraryEmpty')}</p>
          ) : (
            <ul className="flex max-h-64 flex-col overflow-y-auto">
              {library.map((sample) => (
                <li key={sample.id}>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void run(() => actions.assignSample(slot, sample.id))}
                    className="flex w-full justify-between gap-2 px-2 py-1 text-left text-sm hover:bg-background"
                  >
                    <span className="text-heading">{sample.name}</span>
                    <span className="text-xs text-muted-foreground">
                      {formatSeconds(
                        t,
                        sample.md7.info.frames,
                        sample.md7.info.sampleRate,
                        i18n.language,
                      )}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
        <section aria-labelledby={`${headingId}-card`}>
          <h3 id={`${headingId}-card`} className="mb-1 flex items-center gap-2 text-base">
            <HardDrive size={16} aria-hidden />
            {t('picker.onCard')}
          </h3>
          {wavs.length === 0 ? (
            <p className="text-sm text-muted-foreground">{t('picker.cardEmpty')}</p>
          ) : (
            <ul className="flex max-h-64 flex-col overflow-y-auto">
              {wavs.map((entry) => (
                <li key={entry.path}>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void run(() => actions.assign(slot, entry.path))}
                    className="w-full px-2 py-1 text-left font-mono text-sm break-all hover:bg-background"
                  >
                    {entry.path}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </Panel>
  )
}
