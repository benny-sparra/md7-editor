/** F1: open the SD card, see what's wrong with it and save (docs/v1-spec.md §4). */
import { CircleCheck, Save, TriangleAlert } from 'lucide-react'
import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'

import type { CardController } from '@/hooks/use-card'
import type { SetController } from '@/hooks/use-set'
import { serialiseLoadInfo } from '@/lib/card/serialise'
import { KIT_EMPTY, KIT_KEYS, SLOT_COUNT } from '@/lib/card/types'
import { useDevice } from '@/lib/device/device-provider'
import { cn } from '@/lib/utils'
import { Button, Panel } from '@/components/ui/controls'
import { SweepGauge } from '@/components/ui/disc'
import { RowMenu } from '@/components/ui/row-menu'
import { Md7Wireframe } from '@/components/shell/md7-wireframe'
import { useTimeFormat } from './card-backup'
import { CardError, OpenCardButton } from './card-gate'
import { IssueList } from './issue-list'

/** One count out of a fixed number, as a knob's sweep with the count in its middle. */
function Gauge({ label, value, max }: { label: string; value: number; max: number }) {
  const { t } = useTranslation()
  return (
    <div className="flex flex-col items-center gap-1">
      <dt className="order-last text-sm text-muted-foreground">{label}</dt>
      {/* The arc's open foot leaves the box's last 12px empty: the negative margin brings the label up to it. */}
      <dd className="relative -mb-3 grid size-20 place-items-center text-center">
        <SweepGauge
          value={value / max}
          size={80}
          className="absolute inset-0 text-accent motion-safe:animate-enter"
        />
        <span className="leading-none">
          <span className="font-display text-2xl font-bold text-heading">{value}</span>
          <span aria-hidden className="text-xs text-muted-foreground">
            {t('card.summary.fraction', { max })}
          </span>{' '}
          <span className="sr-only">{t('card.summary.of', { max })}</span>
        </span>
      </dd>
    </div>
  )
}

/** The big MD-7 drawing, on a platter's grooves. Decoration only. */
function Showpiece() {
  return (
    <div aria-hidden className="relative h-56 min-w-0 overflow-hidden sm:h-72">
      <span className="absolute top-1/2 left-1/2 size-[34rem] -translate-x-1/2 -translate-y-1/2 chrome-grooves motion-safe:animate-groove-pulse" />
      <Md7Wireframe weight={1.6} className="absolute inset-0 size-full" />
    </div>
  )
}

/** The screen's first panel: the drawing beside what it says. */
function Hero({ className, children }: { className: string; children: ReactNode }) {
  return (
    <section
      className={cn(
        'grid items-center overflow-hidden rounded-sm border border-border bg-surface',
        className,
      )}
    >
      {children}
    </section>
  )
}

export function CardScreen({ card, set }: { card: CardController; set: SetController }) {
  const { t } = useTranslation()
  const device = useDevice()
  const time = useTimeFormat()
  const { status, label, writable, entries, info, issues, probing, backupZip, busy } = card.state
  // SET4 replaces this with the apply plan dialog. Until then Save applies the active Set as it
  // stands, keeping files it no longer uses, and counts as dirty when its manifest differs.
  const record = set.state.record
  const dirty =
    record !== null &&
    (card.state.manifestText === null || serialiseLoadInfo(record.info) !== serialiseLoadInfo(info))
  const saving = busy !== null
  const save = async () => {
    await set.actions.flush()
    if (!record) return
    const plan = await card.actions.plan(record)
    if (plan) await card.actions.apply(plan, { removeUnused: false })
  }

  if (status !== 'ready') {
    return (
      <div className="flex flex-col gap-4">
        <h2 className="sr-only">{t('card.title')}</h2>
        <Hero className="md:grid-cols-2">
          <Showpiece />
          <div className="p-6">
            <CardError card={card} />
            <p className="mb-4 text-base text-heading">{t('card.intro')}</p>
            <OpenCardButton card={card} />
          </div>
        </Hero>
      </div>
    )
  }

  const wavs = entries.filter((entry) => entry.kind === 'file' && /\.wav$/i.test(entry.path))
  const keys = info.kit.filter((value) => value !== KIT_EMPTY).length

  return (
    <div className="flex flex-col gap-4">
      <h2 className="sr-only">{t('card.title')}</h2>
      <CardError card={card} />
      <Hero className="md:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)]">
        <Showpiece />
        <div className="flex min-w-0 flex-col gap-5 p-6">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="font-display text-xs font-semibold tracking-[0.16em] text-muted-foreground uppercase">
                {t('card.title')}
              </p>
              <p className="truncate font-mono text-3xl text-heading">{label}</p>
            </div>
            <RowMenu
              label={t('card.actions')}
              variant="secondary"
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
          </div>
          <div className="flex flex-wrap items-center gap-x-8 gap-y-4">
            <dl className="flex gap-6">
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
          <div className="flex flex-col items-start gap-2">
            <Button
              variant="primary"
              icon={<Save size={16} aria-hidden />}
              disabled={!dirty || saving || !writable}
              onClick={() => void save()}
            >
              {saving ? t('card.saving') : t('card.save')}
            </Button>
            {backupZip && (
              <p role="status" className="text-xs text-muted-foreground">
                {t('card.backup.zipTaken', {
                  file: backupZip.fileName,
                  time: time(backupZip.takenAt),
                })}
              </p>
            )}
          </div>
          {probing > 0 && (
            <p role="status" className="text-sm text-muted-foreground">
              {t('card.probing', { count: probing })}
            </p>
          )}
        </div>
      </Hero>
      {issues.length > 0 && (
        <Panel title={t('card.issues.title')} labelledBy="issues-heading">
          <IssueList card={card} set={set} />
        </Panel>
      )}
    </div>
  )
}
