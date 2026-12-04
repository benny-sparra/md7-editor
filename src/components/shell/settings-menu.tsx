/**
 * Editor settings, dropped down from the header: the nuts and bolts rather than the MD-7's own
 * settings (the Settings screen): the MD-7 link, language, emulator or hardware, the open card's
 * backups beside the local workspace's storage, and what this browser can do.
 */
import { Archive, Check, Cog, Cpu, Globe, HardDrive, Languages, Minus, Usb, X } from 'lucide-react'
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

import type { CardController } from '@/hooks/use-card'
import type { SetController } from '@/hooks/use-set'
import type { MonitorActions, MonitorState } from '@/hooks/use-monitor'
import { changeLocale } from '@/i18n'
import { supportedLocales, type SupportedLocale } from '@/i18n/locale'
import {
  emulatorHref,
  midiSupported,
  persistStorage,
  storageStatus,
  type StorageStatus,
} from '@/lib/device/browser-status'
import { useDevice } from '@/lib/device/device-provider'
import { cn } from '@/lib/utils'
import { formatBytes } from '@/components/format'
import { Button, inputClass } from '@/components/ui/controls'
import { SweepGauge } from '@/components/ui/disc'
import { CardBackup } from '@/components/card/card-backup'
import { Md7Link } from './md7-link'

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

function languageName(locale: string) {
  try {
    return new Intl.DisplayNames([locale], { type: 'language' }).of(locale) ?? locale
  } catch {
    return locale
  }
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
        disabled={supportedLocales.length < 2}
        onChange={(event) => void changeLocale(event.target.value as SupportedLocale)}
      >
        {supportedLocales.map((locale) => (
          <option key={locale} value={locale}>
            {languageName(locale)}
          </option>
        ))}
      </select>
    </Section>
  )
}

function ModeSection() {
  const { t } = useTranslation()
  const device = useDevice()
  const emulated = device.kind === 'emulated'
  return (
    <Section icon={Cpu} title={t('editorSettings.mode')}>
      <p className="text-sm text-heading">
        {emulated ? t('editorSettings.modeEmulated') : t('editorSettings.modeReal')}
      </p>
      <a
        href={emulatorHref(window.location, !emulated)}
        title={t('editorSettings.modeReload')}
        className="text-sm text-glow underline-offset-2 hover:underline"
      >
        {emulated ? t('editorSettings.useReal') : t('editorSettings.useEmulator')}
      </a>
    </Section>
  )
}

function BrowserSection() {
  const { t } = useTranslation()
  const { cardSupport } = useDevice()
  const rows: [string, boolean][] = [
    [t('editorSettings.support.midi'), midiSupported()],
    [t('editorSettings.support.picker'), cardSupport.picker],
    [t('editorSettings.support.opfs'), cardSupport.opfs],
    [t('editorSettings.support.move'), cardSupport.move],
  ]
  return (
    <Section icon={Globe} title={t('editorSettings.browser')}>
      <ul className="grid grid-cols-2 gap-1 text-sm">
        {rows.map(([label, ok]) => (
          <li key={label} className="flex items-center gap-2">
            {ok ? (
              <Check size={14} aria-hidden className="shrink-0 text-glow" />
            ) : (
              <Minus size={14} aria-hidden className="shrink-0 text-muted-foreground" />
            )}
            <span className={ok ? 'text-heading' : 'text-muted-foreground'}>{label}</span>
            <span className="sr-only">
              {ok ? t('editorSettings.support.yes') : t('editorSettings.support.no')}
            </span>
          </li>
        ))}
      </ul>
    </Section>
  )
}

function StorageSection() {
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
  const triggerRef = useRef<HTMLSpanElement>(null)
  const panelRef = useRef<HTMLDivElement>(null)
  const titleId = useId()
  const panelId = useId()
  const [anchor, setAnchor] = useState<{ top: number; right: number } | null>(null)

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

  return (
    <>
      <span ref={triggerRef} className="flex">
        <Button
          className="flex-1 justify-center"
          aria-label={t('app.editorSettings')}
          title={t('app.editorSettings')}
          aria-expanded={open}
          aria-controls={open ? panelId : undefined}
          icon={<Cog size={16} aria-hidden />}
          onClick={() => onOpenChange(!open)}
        />
      </span>
      {open && (
        <div
          ref={panelRef}
          id={panelId}
          popover={POPOVER ? 'manual' : undefined}
          role="dialog"
          aria-labelledby={titleId}
          tabIndex={-1}
          style={anchor ? { top: anchor.top, right: anchor.right } : undefined}
          className="fixed inset-auto m-0 flex max-h-[calc(100dvh-7rem)] w-[min(36rem,calc(100vw-1rem))] flex-col overflow-y-auto rounded-sm bg-surface p-0 text-foreground shadow-[0_18px_40px_rgb(0_0_0/0.55),0_2px_6px_rgb(0_0_0/0.4)] outline-none"
        >
          <div className="sticky top-0 z-10 flex items-center gap-2 border-b border-border chrome py-1.5 pr-1.5 pl-4">
            <Cog size={16} aria-hidden className="text-chrome-ink-muted" />
            <h2 id={titleId} className="text-base text-chrome-ink">
              {t('editorSettings.title')}
            </h2>
            <Button
              variant="quietOnChrome"
              className="ml-auto px-1.5"
              aria-label={t('common.close')}
              icon={<X size={16} aria-hidden />}
              onClick={() => {
                onOpenChange(false)
                triggerRef.current?.querySelector('button')?.focus()
              }}
            />
          </div>
          <div className="flex flex-col gap-3 p-3">
            <Section icon={Usb} title={t('monitor.title')}>
              <Md7Link monitor={monitor} />
            </Section>
            <div className="grid gap-3 sm:grid-cols-2">
              <LanguageSection />
              <ModeSection />
            </div>
            <div className={cn('grid gap-3', card.state.status === 'ready' && 'sm:grid-cols-2')}>
              {card.state.status === 'ready' && (
                <Section icon={Archive} title={t('card.backup.title')}>
                  <CardBackup card={card} set={set} />
                </Section>
              )}
              <StorageSection />
            </div>
            <BrowserSection />
          </div>
        </div>
      )}
    </>
  )
}
