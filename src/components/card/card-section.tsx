/**
 * The SD card, on the Sets screen: a destination for the active Set and a way to bring a card in
 * as a new Set (docs/plan/sets-build.md §2). Open a card, see what's wrong with it, compare it with
 * the active Set and apply the Set to it, or import it.
 */
import { CircleCheck, TriangleAlert } from 'lucide-react'
import { useTranslation } from 'react-i18next'

import type { CardController } from '@/hooks/use-card'
import type { SetController } from '@/hooks/use-set'
import { KIT_EMPTY, KIT_KEYS, SLOT_COUNT } from '@/lib/card/types'
import { useDevice } from '@/lib/device/device-provider'
import { Panel } from '@/components/ui/controls'
import { SweepGauge } from '@/components/ui/disc'
import { RowMenu } from '@/components/ui/row-menu'
import { Md7Wireframe } from '@/components/shell/md7-wireframe'
import { useTimeFormat } from './card-backup'
import { CardError, OpenCardButton } from './card-gate'
import { CompareWithSet } from './compare-with-set'
import { IssueList, cardFixes } from './issue-list'
import { MicTakes, unusedMicTakes } from './mic-takes'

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

/** The MD-7 drawing on a platter's grooves, while no card is open. Decoration only. */
function Showpiece() {
  return (
    <div aria-hidden className="relative h-40 min-w-0 overflow-hidden">
      <span className="absolute top-1/2 left-1/2 size-[26rem] -translate-x-1/2 -translate-y-1/2 chrome-grooves motion-safe:animate-groove-pulse" />
      <Md7Wireframe weight={1.6} className="absolute inset-0 size-full" />
    </div>
  )
}

export function CardSection({ card, set }: { card: CardController; set: SetController }) {
  const { t } = useTranslation()
  const device = useDevice()
  const time = useTimeFormat()
  const { status, label, writable, entries, info, issues, probing, backupZip } = card.state

  if (status !== 'ready') {
    return (
      <Panel title={t('card.title')} labelledBy="card-heading">
        <Showpiece />
        <CardError card={card} />
        <p className="mb-4 text-sm text-heading">{t('card.intro')}</p>
        <OpenCardButton card={card} />
      </Panel>
    )
  }

  const wavs = entries.filter((entry) => entry.kind === 'file' && /\.wav$/i.test(entry.path))
  const keys = info.kit.filter((value) => value !== KIT_EMPTY).length
  const takes = unusedMicTakes(card)

  return (
    <div className="flex flex-col gap-4">
      <Panel
        title={t('card.title')}
        labelledBy="card-heading"
        actions={
          <RowMenu
            label={t('card.actions')}
            variant="quietOnChrome"
            className="px-2"
            items={[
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
        }
      >
        <div className="flex flex-col gap-4">
          <CardError card={card} />
          <p className="truncate font-mono text-2xl text-heading">{label}</p>
          <div className="flex flex-wrap items-center gap-x-8 gap-y-4">
            <dl className="flex gap-5">
              <Gauge label={t('card.summary.slots')} value={info.slots.length} max={SLOT_COUNT} />
              <Gauge label={t('card.summary.keys')} value={keys} max={KIT_KEYS} />
            </dl>
            <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-1 text-sm">
              <dt className="text-muted-foreground">{t('card.summary.access')}</dt>
              <dd className="text-heading">
                {writable ? t('card.summary.writable') : t('card.summary.readOnly')}
              </dd>
              <dt className="text-muted-foreground">{t('card.summary.wavs')}</dt>
              <dd className="text-heading">{wavs.length}</dd>
            </dl>
          </div>
          {issues.length === 0 ? (
            <p className="flex items-center gap-2 text-sm text-heading">
              <CircleCheck size={16} aria-hidden className="shrink-0 text-glow" />
              {t('card.issues.none')}
            </p>
          ) : (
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
              {t('card.backup.zipTaken', {
                file: backupZip.fileName,
                time: time(backupZip.takenAt),
              })}
            </p>
          )}
          {probing > 0 && (
            <p role="status" className="text-sm text-muted-foreground">
              {t('card.probing', { count: probing })}
            </p>
          )}
        </div>
      </Panel>
      <CompareWithSet card={card} set={set} />
      {issues.length > 0 && (
        <Panel title={t('card.issues.title')} labelledBy="issues-heading">
          <IssueList issues={issues} fixFor={cardFixes(card)} none={t('card.issues.none')} />
        </Panel>
      )}
      {takes.length > 0 && <MicTakes card={card} takes={takes} />}
    </div>
  )
}
