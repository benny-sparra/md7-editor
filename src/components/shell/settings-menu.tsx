/**
 * Editor settings, dropped down from the header: the nuts and bolts rather than the MD-7's own
 * settings (the Settings screen): the MD-7 link, language, the open card's backups, the local
 * workspace's storage, whether visits are counted and whether the editor opens offline.
 */
import {
  Archive,
  ChartNoAxesColumn,
  Cog,
  HardDrive,
  Languages,
  Usb,
  WifiOff,
  X,
} from 'lucide-react'
import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type ComponentType,
  type ReactNode,
} from 'react'
import { useTranslation } from 'react-i18next'

import { useBackup, type BackupController } from '@/hooks/use-backup'
import type { CardController } from '@/hooks/use-card'
import { useOffline } from '@/hooks/use-offline'
import type { SetController } from '@/hooks/use-set'
import type { MonitorActions, MonitorState } from '@/hooks/use-monitor'
import { changeLocale } from '@/i18n'
import { localeNames, supportedLocales, type SupportedLocale } from '@/i18n/locale'
import { persistStorage, storageStatus, type StorageStatus } from '@/lib/device/browser-status'
import { canCountPageViews, countsPageViews, setCountsPageViews } from '@/lib/device/page-views'
import { cn } from '@/lib/utils'
import { formatBytes } from '@/components/format'
import { Button, inputClass } from '@/components/ui/controls'
import { SweepGauge } from '@/components/ui/disc'
import { Switch } from '@/components/ui/switch'
import { CardBackup } from '@/components/card/card-backup'
import { Md7Link } from './md7-link'
import { LoadUpdateButton } from './update-notice'
import { BackupButtons, BackupStatus } from './workspace-backup'

type SectionIcon = ComponentType<{ size?: number; className?: string; 'aria-hidden'?: boolean }>

/** Keeps the panel clear of the window edges. */
const MARGIN = 8
/** The top layer lifts the panel above the floating windows; without it the panel stays inline. */
const POPOVER = typeof HTMLElement !== 'undefined' && 'showPopover' in HTMLElement.prototype

function Section({
  icon: Icon,
  title,
  className,
  children,
}: {
  icon: SectionIcon
  title: string
  className?: string
  children: ReactNode
}) {
  const id = useId()
  return (
    <section
      aria-labelledby={id}
      className={cn(
        'flex flex-col gap-2 rounded-sm border border-border bg-background p-3',
        className,
      )}
    >
      <h3
        id={id}
        className="flex items-center gap-2 font-display text-[11px] font-semibold tracking-[0.16em] text-chrome-ink-muted uppercase"
      >
        <Icon size={14} aria-hidden />
        {title}
      </h3>
      {children}
    </section>
  )
}

function LanguageSection() {
  const { t, i18n } = useTranslation()
  const id = useId()
  return (
    <Section icon={Languages} title={t('editorSettings.language')}>
      <label htmlFor={id} className="sr-only">
        {t('editorSettings.language')}
      </label>
      <select
        id={id}
        className={cn(inputClass, 'w-full')}
        value={i18n.language}
        onChange={(event) => void changeLocale(event.target.value as SupportedLocale)}
      >
        {supportedLocales.map((locale) => (
          <option key={locale} value={locale} lang={locale}>
            {localeNames[locale]}
          </option>
        ))}
      </select>
    </Section>
  )
}

function StorageSection({
  backup,
  onStart,
}: {
  backup: BackupController
  /** Closes the settings, which would cover the toasts and the dialog. */
  onStart: () => void
}) {
  const { t, i18n } = useTranslation()
  const [status, setStatus] = useState<StorageStatus | null | 'loading'>('loading')

  useEffect(() => {
    let current = true
    const load = async () => {
      const next = await storageStatus()
      if (current) setStatus(next)
    }
    void load()
    return () => {
      current = false
    }
  }, [])

  const keep = async () => {
    const persisted = await persistStorage()
    setStatus((before) => (before && before !== 'loading' ? { ...before, persisted } : before))
  }

  const bytes = (value: number) => formatBytes(t, value, i18n.language)
  const known = status !== 'loading' && status !== null

  return (
    <Section icon={HardDrive} title={t('editorSettings.storage')}>
      <div className="flex items-center gap-4">
        {known && status.usage !== null && status.quota !== null ? (
          <p className="relative grid size-20 shrink-0 place-items-center text-center">
            <SweepGauge
              value={status.quota > 0 ? status.usage / status.quota : 0}
              size={80}
              className="absolute inset-0 text-accent motion-safe:animate-enter"
            />
            <span className="flex flex-col leading-none">
              <span className="font-display text-base font-bold text-heading">
                {bytes(status.usage)}
              </span>{' '}
              <span className="text-xs text-muted-foreground">
                {t('editorSettings.storageOf', { quota: bytes(status.quota) })}
              </span>
            </span>
          </p>
        ) : (
          <p className="text-sm text-heading">
            {status === 'loading' ? t('app.loadingScreen') : t('editorSettings.storageUnknown')}
          </p>
        )}
        {known && status.persisted !== null && (
          <div className="flex min-w-0 flex-1 flex-col items-start gap-2">
            <p className="text-xs text-muted-foreground">
              {status.persisted ? t('editorSettings.persisted') : t('editorSettings.notPersisted')}
            </p>
            {!status.persisted && (
              <Button className="shrink-0" onClick={() => void keep()}>
                {t('editorSettings.persist')}
              </Button>
            )}
          </div>
        )}
      </div>
      {backup.state.available && <BackupButtons backup={backup} onStart={onStart} />}
    </Section>
  )
}

function VisitsSection() {
  const { t } = useTranslation()
  const [counted, setCounted] = useState(countsPageViews)
  return (
    <Section icon={ChartNoAxesColumn} title={t('editorSettings.visits')}>
      <div className="flex">
        <Switch
          label={t('editorSettings.countVisits')}
          checked={counted}
          onChange={(on) => {
            setCountsPageViews(on)
            setCounted(on)
          }}
        />
      </div>
      <p className="text-xs text-muted-foreground">{t('editorSettings.visitsHelp')}</p>
    </Section>
  )
}

/** Last in the panel, so nothing moves when a new version arrives while it's open. */
function OfflineSection({ set }: { set: SetController }) {
  const { t } = useTranslation()
  const { status, update, load } = useOffline(set.actions.flush)
  if (status === 'off') return null
  return (
    <Section icon={WifiOff} title={t('editorSettings.offline')}>
      <p className="text-xs text-muted-foreground">{t(`editorSettings.offlineStatus.${status}`)}</p>
      {update !== 'none' && (
        <div className="flex flex-col items-start gap-2">
          <p className="text-sm text-heading">{t('app.update.ready')}</p>
          <p className="text-xs text-muted-foreground">{t('app.update.body')}</p>
          <LoadUpdateButton load={load} />
        </div>
      )}
    </Section>
  )
}

/** The header button and, while open, the panel that drops down from it. */
export function SettingsMenu({
  open,
  onOpenChange,
  monitor,
  card,
  set,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  monitor: { state: MonitorState; actions: MonitorActions }
  card: CardController
  set: SetController
}) {
  const { t } = useTranslation()
  const backup = useBackup(set)
  const triggerRef = useRef<HTMLSpanElement>(null)
  const panelRef = useRef<HTMLDivElement>(null)
  const titleId = useId()
  const panelId = useId()
  const [anchor, setAnchor] = useState<{ top: number; right: number } | null>(null)
  // Until MIDI is granted or refused, the nav row's Connect MIDI is all there is to say, so the
  // section shows only where that row has no room for it. Once granted or refused it shows at
  // every width and stays, so trying again doesn't remove the button that was pressed.
  const [showLink, setShowLink] = useState(false)
  if (!showLink && (monitor.state.access === 'ready' || monitor.state.error)) setShowLink(true)

  // The panel sits in the top layer, above the floating windows, so it is placed by hand under
  // the button's right edge.
  useLayoutEffect(() => {
    if (!open) return
    const place = () => {
      const rect = triggerRef.current?.getBoundingClientRect()
      if (!rect) return
      setAnchor({
        top: rect.bottom + MARGIN,
        right: Math.max(MARGIN, window.innerWidth - rect.right),
      })
    }
    place()
    const panel = panelRef.current
    panel?.showPopover?.()
    panel?.focus()
    window.addEventListener('resize', place)
    return () => {
      window.removeEventListener('resize', place)
      if (panel?.matches?.(':popover-open')) panel.hidePopover()
    }
  }, [open])

  // Escape and a press anywhere else close it; Escape hands focus back to the button.
  useEffect(() => {
    if (!open) return
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      onOpenChange(false)
      triggerRef.current?.querySelector('button')?.focus()
    }
    const onPointer = (event: PointerEvent) => {
      const target = event.target as Node
      if (panelRef.current?.contains(target) || triggerRef.current?.contains(target)) return
      onOpenChange(false)
    }
    document.addEventListener('keydown', onKey)
    document.addEventListener('pointerdown', onPointer)
    return () => {
      document.removeEventListener('keydown', onKey)
      document.removeEventListener('pointerdown', onPointer)
    }
  }, [open, onOpenChange])

  const close = () => {
    onOpenChange(false)
    triggerRef.current?.querySelector('button')?.focus()
  }

  return (
    <>
      <span ref={triggerRef} className="flex">
        <Button
          aria-label={t('app.editorSettings')}
          title={t('app.editorSettings')}
          aria-expanded={open}
          aria-controls={open ? panelId : undefined}
          icon={<Cog size={16} aria-hidden />}
          onClick={() => onOpenChange(!open)}
        />
      </span>
      <BackupStatus backup={backup} />
      {open && (
        <div
          ref={panelRef}
          id={panelId}
          popover={POPOVER ? 'manual' : undefined}
          role="dialog"
          aria-labelledby={titleId}
          tabIndex={-1}
          style={anchor ? { top: anchor.top, right: anchor.right } : undefined}
          className="fixed inset-auto m-0 flex max-h-[calc(100dvh-7rem)] w-[min(26rem,calc(100vw-1rem))] flex-col overflow-hidden rounded-sm bg-surface p-0 text-foreground shadow-[0_18px_40px_rgb(0_0_0/0.55),0_2px_6px_rgb(0_0_0/0.4)] outline-none"
        >
          <div className="flex items-center gap-2 border-b border-border chrome py-1.5 pr-1.5 pl-4">
            <Cog size={16} aria-hidden className="text-chrome-ink-muted" />
            <h2 id={titleId} className="text-base text-chrome-ink">
              {t('editorSettings.title')}
            </h2>
            <Button
              variant="quietOnChrome"
              className="ml-auto px-1.5"
              aria-label={t('common.close')}
              icon={<X size={16} aria-hidden />}
              onClick={close}
            />
          </div>
          <div className="relative flex min-h-0 flex-col gap-3 overflow-y-auto p-3">
            <Section
              icon={Usb}
              title={t('monitor.title')}
              className={showLink ? undefined : 'md:hidden'}
            >
              <Md7Link monitor={monitor} />
            </Section>
            <LanguageSection />
            {card.state.status === 'ready' && (
              <Section icon={Archive} title={t('card.backup.title')}>
                <CardBackup card={card} set={set} />
              </Section>
            )}
            <StorageSection backup={backup} onStart={close} />
            {canCountPageViews() && <VisitsSection />}
            <OfflineSection set={set} />
          </div>
        </div>
      )}
    </>
  )
}
