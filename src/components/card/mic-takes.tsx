/**
 * Mic takes on the card that no slot uses, each with "Add to Library" (docs/plan/sets-build.md §2).
 * Nothing is added without the user asking.
 */
import { Check, LibraryBig } from 'lucide-react'
import { useId } from 'react'
import { useTranslation } from 'react-i18next'

import type { CardController } from '@/hooks/use-card'
import { useImport } from '@/hooks/use-import'
import { baseName } from '@/lib/card/card-store'
import { Button } from '@/components/ui/controls'
import { DiscIcon } from '@/components/ui/disc'

const MIC_TAKE = /^MIC_TAKE_.*\.wav$/i

/** The card's mic takes that neither its manifest nor any set on it uses. */
export function unusedMicTakes(card: CardController): string[] {
  const manifests = [card.state.info, ...card.state.cardSets.sets.map((set) => set.info)]
  const used = new Set(
    manifests.flatMap((info) => info.slots.map((record) => record.file.toLowerCase())),
  )
  return card.state.entries
    .filter(
      (entry) =>
        entry.kind === 'file' &&
        MIC_TAKE.test(baseName(entry.path)) &&
        !used.has(entry.path.toLowerCase()),
    )
    .map((entry) => entry.path)
}

export function MicTakes({ card, takes }: { card: CardController; takes: readonly string[] }) {
  const { t } = useTranslation()
  const imports = useImport()
  const id = useId()
  const { store } = card.state

  const add = (path: string) => {
    const source = card.actions.fileSource(path)
    if (source) imports.actions.add([source])
  }

  return (
    <section aria-labelledby="mic-takes-heading" className="mt-4 border-t border-border pt-4">
      <h3 id="mic-takes-heading" className="mb-1 text-base">
        {t('card.micTakes.title')}
      </h3>
      <p className="mb-3 text-sm">{t('card.micTakes.body')}</p>
      <ul className="flex flex-col divide-y divide-border border border-border">
        {takes.map((path, index) => {
          const name = baseName(path)
          const item = imports.state.items.findLast((entry) => entry.fileName === name)
          const status =
            item === undefined
              ? null
              : item.status === 'done'
                ? 'added'
                : item.status === 'error'
                  ? 'failed'
                  : 'adding'
          return (
            <li
              key={path}
              className="flex flex-wrap items-center justify-between gap-2 bg-background px-3 py-1.5 text-sm"
            >
              <span id={`${id}-${index}`} className="font-mono text-xs break-all text-heading">
                {path}
              </span>
              <span className="flex items-center gap-2">
                {status && (
                  <span role="status" className="text-xs text-muted-foreground">
                    {t(`card.micTakes.${status}`)}
                  </span>
                )}
                {status === 'added' ? (
                  <Check size={16} aria-hidden className="text-glow" />
                ) : (
                  <Button
                    icon={
                      status === 'adding' ? (
                        <DiscIcon turning />
                      ) : (
                        <LibraryBig size={14} aria-hidden />
                      )
                    }
                    aria-describedby={`${id}-${index}`}
                    disabled={status === 'adding' || !store}
                    onClick={() => add(path)}
                  >
                    {t('card.micTakes.add')}
                  </Button>
                )}
              </span>
            </li>
          )
        })}
      </ul>
    </section>
  )
}
