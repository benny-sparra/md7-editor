/** F3: assign the 13 keys (C4–C5) to slots (docs/v1-spec.md §6). */
import { Eraser, Play, Usb } from 'lucide-react'
import { useEffect, useId, useRef, useState, type DragEvent } from 'react'
import { useTranslation } from 'react-i18next'

import { useAudition } from '@/hooks/use-audition'
import type { CardController } from '@/hooks/use-card'
import { useKit } from '@/hooks/use-kit'
import type { MonitorState } from '@/hooks/use-monitor'
import { KIT_FIRST_NOTE, LIMITS, SLOT_MAX, SLOT_MIN } from '@/lib/card/types'
import { baseName } from '@/lib/card/card-store'
import { cn } from '@/lib/utils'
import { NeedsCard } from '@/components/card/card-gate'
import { errorMessage, kitKeyName } from '@/components/messages'
import { Button, Notice, Panel, inputClass, labelClass } from '@/components/ui/controls'
import { PlatterSpin } from '@/components/ui/disc'
import { InfoTip } from '@/components/ui/info-tip'
import { Md7Device, keyCapClass } from '@/components/device/md7-device'

const SLOT_MIME = 'application/x-md7-slot'

/** A sample name for a key cap: no `.wav`, and free to wrap after each underscore. */
function keyLabel(name: string | null | undefined) {
  if (name == null) return undefined
  return name
    .replace(/\.wav$/i, '')
    .split('_')
    .flatMap((part, index) => (index === 0 ? [part] : [<wbr key={index} />, `_${part}`]))
}

interface KitScreenProps {
  card: CardController
  monitor: MonitorState
  /** Opens the editor settings, where the MD-7 link lives. */
  onOpenSettings: () => void
}

export function KitScreen(props: KitScreenProps) {
  const { t } = useTranslation()
  if (props.card.state.status !== 'ready') {
    return (
      <div className="flex flex-col gap-4">
        <h2 className="sr-only">{t('kit.title')}</h2>
        <NeedsCard card={props.card} />
      </div>
    )
  }
  return <KitEditor {...props} />
}

function KitEditor({ card, monitor, onOpenSettings }: KitScreenProps) {
  const { t } = useTranslation()
  const kit = useKit(card)
  const audition = useAudition()
  const [selected, setSelected] = useState(0)
  const [dropTarget, setDropTarget] = useState<number | null>(null)
  const [playFromDevice, setPlayFromDevice] = useState(true)
  const panelId = useId()
  const { pads } = kit.state
  const pad = pads[selected]
  const records = card.state.info.slots.filter(
    (record) => record.slot >= SLOT_MIN && record.slot <= SLOT_MAX,
  )
  const { store } = card.state

  const play = (key: number) => {
    const record = pads[key]?.record
    if (record && store) void audition.actions.playSlot(store, record)
  }
  const selectedName =
    pad.displayName ?? (pad.slot === null ? t('kit.empty') : t('kit.missing', { slot: pad.slot }))

  // Audition keys as the MD-7 plays them (spec §6). Only new presses play.
  const heldBefore = useRef<readonly number[]>([])
  const playRef = useRef(play)
  playRef.current = play
  useEffect(() => {
    const before = heldBefore.current
    heldBefore.current = monitor.monitor.heldNotes
    if (!playFromDevice) return
    for (const note of monitor.monitor.heldNotes) {
      if (!before.includes(note)) playRef.current(note - KIT_FIRST_NOTE)
    }
  }, [monitor.monitor.heldNotes, playFromDevice])

  const onDrop = (key: number, event: DragEvent) => {
    event.preventDefault()
    setDropTarget(null)
    const slot = Number(event.dataTransfer.getData(SLOT_MIME))
    if (records.some((record) => record.slot === slot)) {
      kit.actions.assign(key, slot)
      setSelected(key)
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <h2 className="sr-only">{t('kit.title')}</h2>
      {audition.state.error && (
        <Notice tone="error" role="alert">
          {errorMessage(t, audition.state.error)}
        </Notice>
      )}
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_16rem]">
        <div className="flex min-w-0 flex-col gap-4">
          <Panel>
            <Md7Device
              navigable
              controls={false}
              label={t('kit.pads')}
              screen={
                <>
                  <span>{kitKeyName(selected)}</span>
                  <span className="truncate text-glow/70">{selectedName}</span>
                </>
              }
              renderKey={(key, black) => {
                const item = pads[key]
                const held = monitor.monitor.heldNotes.includes(item.note)
                return (
                  <button
                    type="button"
                    data-key={key}
                    aria-pressed={selected === key}
                    aria-controls={panelId}
                    aria-label={t('kit.pad', {
                      note: kitKeyName(key),
                      name:
                        item.displayName ??
                        (item.slot === null
                          ? t('kit.empty')
                          : t('kit.missing', { slot: item.slot })),
                    })}
                    aria-keyshortcuts="Delete"
                    onClick={() => {
                      setSelected(key)
                      play(key)
                    }}
                    onKeyDown={(event) => {
                      if (event.key !== 'Delete' && event.key !== 'Backspace') return
                      event.preventDefault()
                      kit.actions.clear(key)
                    }}
                    onDragOver={(event) => {
                      if (!event.dataTransfer.types.includes(SLOT_MIME)) return
                      event.preventDefault()
                      setDropTarget(key)
                    }}
                    onDragLeave={() => setDropTarget(null)}
                    onDrop={(event) => onDrop(key, event)}
                    className={cn(
                      'flex w-full min-w-0 flex-col items-start justify-between p-1.5 text-left text-[11px] leading-tight outline-offset-2',
                      black ? 'h-20' : 'h-28',
                      keyCapClass(black, held),
                      (selected === key || dropTarget === key) &&
                        'outline-2 outline-glow outline-solid',
                    )}
                  >
                    <span className="font-mono opacity-70">{kitKeyName(key)}</span>
                    <span
                      className={cn(
                        'line-clamp-3 w-full font-medium break-words',
                        item.slot === null &&
                          !held &&
                          (black ? 'opacity-75' : 'text-key-ink-muted'),
                      )}
                    >
                      {keyLabel(item.displayName) ??
                        (item.slot === null
                          ? t('kit.empty')
                          : t('kit.missing', { slot: item.slot }))}
                    </span>
                    {item.slot !== null && (
                      <span className="font-mono opacity-70">{item.slot}</span>
                    )}
                  </button>
                )
              }}
            />
          </Panel>
          <Panel
            title={t('kit.keyTitle', { note: kitKeyName(selected) })}
            labelledBy={`${panelId}-h`}
            actions={<InfoTip>{t('kit.bootNote')}</InfoTip>}
          >
            <div id={panelId} className="flex flex-wrap items-end gap-3">
              <label className={labelClass}>
                {t('kit.slotFor', { note: kitKeyName(selected) })}
                <select
                  className={inputClass}
                  value={pad.slot ?? ''}
                  onChange={(event) => {
                    const value = event.target.value
                    if (value === '') kit.actions.clear(selected)
                    else kit.actions.assign(selected, Number(value))
                  }}
                >
                  <option value="">{t('kit.empty')}</option>
                  {pad.slot !== null && !pad.record && (
                    <option value={pad.slot}>{t('kit.missing', { slot: pad.slot })}</option>
                  )}
                  {records.map((record) => (
                    <option key={record.slot} value={record.slot}>
                      {record.slot} · {baseName(record.file).slice(0, LIMITS.nameDisplayChars)}
                    </option>
                  ))}
                </select>
              </label>
              <Button
                icon={<Play size={16} aria-hidden />}
                disabled={!pad.record}
                onClick={() => play(selected)}
              >
                {t('kit.audition')}
              </Button>
              <Button
                icon={<Eraser size={16} aria-hidden />}
                disabled={pad.slot === null}
                onClick={() => kit.actions.clear(selected)}
              >
                {t('kit.clear')}
              </Button>
            </div>
            <label className="mt-3 flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                className="accent-accent"
                checked={playFromDevice}
                onChange={(event) => setPlayFromDevice(event.target.checked)}
              />
              {t('kit.playFromDevice')}
            </label>
            {monitor.connection !== 'connected' && (
              <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                <span>{t(`monitor.state.${monitor.connection}`)}</span>
                <Button
                  variant="quiet"
                  className="px-2 py-0.5 text-xs"
                  icon={<Usb size={14} aria-hidden />}
                  onClick={onOpenSettings}
                >
                  {t('monitor.setUp')}
                </Button>
              </div>
            )}
          </Panel>
        </div>
        <div className="flex min-w-0 flex-col gap-4">
          <Panel title={t('kit.slotsTitle')} labelledBy={`${panelId}-slots`}>
            <p className="mb-2 text-xs text-muted-foreground">{t('kit.dragHint')}</p>
            {records.length === 0 ? (
              <p className="text-sm">{t('kit.noSlots')}</p>
            ) : (
              <ul className="flex max-h-96 flex-col overflow-y-auto text-sm">
                {records.map((record) => {
                  const playing = audition.state.playing === `slot:${record.slot}`
                  const name = baseName(record.file).slice(0, LIMITS.nameDisplayChars)
                  return (
                    <li key={record.slot} className="flex items-center gap-1.5 py-0.5">
                      <button
                        type="button"
                        aria-label={
                          playing
                            ? t('audition.stop')
                            : t('kit.preview', { slot: record.slot, name })
                        }
                        aria-pressed={playing}
                        onClick={() =>
                          playing
                            ? audition.actions.stop()
                            : store && void audition.actions.playSlot(store, record)
                        }
                        className={cn(
                          'relative flex size-6 shrink-0 items-center justify-center rounded-full',
                          playing ? 'machined-accent text-on-accent' : 'machined text-glow',
                        )}
                      >
                        {playing ? (
                          <PlatterSpin />
                        ) : (
                          <Play size={11} aria-hidden fill="currentColor" className="ml-px" />
                        )}
                      </button>
                      <button
                        type="button"
                        draggable
                        onDragStart={(event) => {
                          event.dataTransfer.setData(SLOT_MIME, String(record.slot))
                          event.dataTransfer.effectAllowed = 'link'
                        }}
                        onClick={() => kit.actions.assign(selected, record.slot)}
                        aria-label={t('kit.assignTo', {
                          slot: record.slot,
                          name,
                          note: kitKeyName(selected),
                        })}
                        className="flex min-w-0 flex-1 cursor-grab gap-2 rounded-xs px-1.5 py-1 text-left hover:bg-raised"
                      >
                        <span className="font-mono text-muted-foreground">{record.slot}</span>
                        <span className="truncate text-heading">{name}</span>
                      </button>
                    </li>
                  )
                })}
              </ul>
            )}
          </Panel>
        </div>
      </div>
    </div>
  )
}
