/**
 * The SD card on the Home screen, a destination for the active Set and a way to bring a card in as
 * a new Set (docs/plan/sets-build.md §2). `CardItem` is its half of the Your Sets panel: the card's
 * name and gauges, how it stands against the active Set, and one menu for the rest. `CardExtras`
 * holds what only some cards need: their problems and their unused mic takes.
 */
import { TriangleAlert } from 'lucide-react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'

import type { CardController } from '@/hooks/use-card'
import type { SetController } from '@/hooks/use-set'
import { KIT_EMPTY, KIT_KEYS, SLOT_COUNT } from '@/lib/card/types'
import { useDevice } from '@/lib/device/device-provider'
import { Panel } from '@/components/ui/controls'
import { SweepGauge } from '@/components/ui/disc'
import { RowMenu } from '@/components/ui/row-menu'
import { useTimeFormat } from './card-backup'
import { CardError, OpenCardButton } from './card-gate'
import { CompareWithSet } from './compare-with-set'
import { IssueList, cardFixes } from './issue-list'
import { MicTakes, unusedMicTakes } from './mic-takes'
import { SdCardArt } from './sd-card-art'

/** One count out of a fixed number, as a knob's sweep with the count in its middle. */
function Gauge({ label, value, max }: { label: string; value: number; max: number }) {
  const { t } = useTranslation()
  return (
    <div className="flex flex-col items-center gap-1">
      <dt className="order-last text-sm text-muted-foreground">{label}</dt>
      <dd className="relative grid size-16 place-items-center text-center">
        <SweepGauge
          value={value / max}
          size={64}
          className="absolute inset-0 text-accent motion-safe:animate-enter"
        />
        <span className="flex flex-col leading-none">
          <span className="font-display text-xl font-bold text-heading">{value}</span>
          <span className="text-xs text-muted-foreground">{t('card.summary.of', { max })}</span>
        </span>
      </dd>
    </div>
  )
}

/** The card's half of the Your Sets panel, named by its own heading. */
export function CardItem({ card, set }: { card: CardController; set: SetController }) {
  const { t } = useTranslation()
  const device = useDevice()
  const time = useTimeFormat()
  const { status, label, info, issues, probing, backupZip, busy } = card.state
  // Bumped by "Compare with the active Set", so the card is compared again even with no change.
  const [round, setRound] = useState(0)

  const heading = (
    <h3
      id="card-heading"
      className="font-display text-xs font-semibold tracking-[0.16em] text-muted-foreground uppercase"
    >
      {t('card.title')}
    </h3>
  )

  if (status !== 'ready') {
    return (
      <section aria-labelledby="card-heading" className="flex flex-col gap-4">
        <div className="flex items-center gap-4">
          <SdCardArt className="h-16 w-12" />
          <div className="flex min-w-0 flex-col gap-1">
            {heading}
            <p className="text-sm text-heading">{t('card.intro')}</p>
          </div>
        </div>
        <CardError card={card} />
        <div>
          <OpenCardButton card={card} />
        </div>
      </section>
    )
  }

  const keys = info.kit.filter((value) => value !== KIT_EMPTY).length

  return (
    <section aria-labelledby="card-heading" className="flex flex-col gap-4">
      <div className="flex items-start gap-4">
        <SdCardArt className="h-16 w-12" />
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          {heading}
          <p className="truncate font-mono text-2xl text-heading">{label}</p>
        </div>
        <RowMenu
          label={t('card.actions')}
          className="px-1.5 text-muted-foreground hover:text-foreground"
          items={[
            ...(set.state.record && busy === null
              ? [
                  {
                    label: t('card.compare.again'),
                    onSelect: () => {
                      setRound(round + 1)
                      void card.actions.rescan()
                    },
                  },
                ]
              : []),
            { label: t('card.rescan'), onSelect: () => void card.actions.rescan() },
            ...(device.cardSupport.picker
              ? [
                  {
                    label: device.emulator ? t('card.openDemo') : t('card.openAnother'),
                    onSelect: () => void card.actions.open(),
                  },
                ]
              : []),
            { label: t('card.close'), onSelect: card.actions.close },
          ]}
        />
      </div>
      <CardError card={card} />
      <dl className="flex gap-5">
        <Gauge label={t('card.summary.slots')} value={info.slots.length} max={SLOT_COUNT} />
        <Gauge label={t('card.summary.keys')} value={keys} max={KIT_KEYS} />
      </dl>
      {issues.length > 0 && (
        <a
          href="#issues-heading"
          className="flex items-center gap-2 text-sm text-heading underline-offset-2 hover:underline"
        >
          <TriangleAlert size={16} aria-hidden className="shrink-0 text-accent" />
          {t('card.issues.found', { count: issues.length })}
        </a>
      )}
      {backupZip && (
        <p role="status" className="text-xs text-muted-foreground">
          {t('card.backup.zipTaken', { file: backupZip.fileName, time: time(backupZip.takenAt) })}
        </p>
      )}
      {probing > 0 && (
        <p role="status" className="text-sm text-muted-foreground">
          {t('card.probing', { count: probing })}
        </p>
      )}
      <CompareWithSet card={card} set={set} round={round} />
    </section>
  )
}

/** The open card's problems and unused mic takes, each only when it has some. */
export function CardExtras({ card }: { card: CardController }) {
  const { t } = useTranslation()
  if (card.state.status !== 'ready') return null
  const { issues } = card.state
  const takes = unusedMicTakes(card)
  if (issues.length === 0 && takes.length === 0) return null
  return (
    <>
      {issues.length > 0 && (
        <Panel title={t('card.issues.title')} labelledBy="issues-heading">
          <IssueList issues={issues} fixFor={cardFixes(card)} none={t('card.issues.none')} />
        </Panel>
      )}
      {takes.length > 0 && <MicTakes card={card} takes={takes} />}
    </>
  )
}
