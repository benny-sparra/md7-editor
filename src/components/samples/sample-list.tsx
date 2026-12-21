/**
 * The list on the Samples screen, laid out as the Pads list is: a tile for each sample to play,
 * choose and star, read down one column and then the next. The tick boxes are one tab stop, moved
 * with the arrow keys, Home and End, and so are the tiles, which are a radio group: the chosen one
 * is shown above the list.
 */
import { Star } from 'lucide-react'
import { useRef, useState, type CSSProperties, type KeyboardEvent } from 'react'
import { useTranslation } from 'react-i18next'

import type { SlotNumber } from '@/lib/card/types'
import type { TagCount } from '@/lib/workspace/tags'
import type { LibrarySample } from '@/lib/workspace/types'
import { cn } from '@/lib/utils'
import { formatRate, formatSeconds } from '@/components/format'
import { kitKeyName } from '@/components/messages'
import type { FilledSlotRow } from '@/components/patches/user-patch-row'
import { Button } from '@/components/ui/controls'
import { AuditionButton } from './audition-button'
import { TagsPopover } from './tags-popover'
import type { AuditionController } from './types'

/** A sample on the list: a Library sample, a slot of the active Set, or both. */
export interface SampleItem {
  /** Who it is in every crate: its Library sample, else its slot. */
  id: string
  name: string
  sample: LibrarySample | undefined
  row: FilledSlotRow | undefined
}

export const withoutWav = (name: string) => name.replace(/\.wav$/i, '')

/** How long it plays, trimmed if it's a slot, and its format. */
export function itemFormat(
  t: Parameters<typeof formatSeconds>[0],
  item: SampleItem,
  language: string,
) {
  const { row, sample } = item
  if (row) {
    const { record } = row
    // An end of 0 means the end of the file.
    const played = Math.max(0, (record.end === 0 ? record.frames : record.end) - record.start)
    return [
      formatSeconds(t, played, record.sample_rate_hz, language),
      formatRate(t, record.sample_rate_hz, record.channels, language),
    ]
  }
  if (!sample) return []
  const { frames, sampleRate, channels } = sample.md7.info
  return [
    formatSeconds(t, frames, sampleRate, language),
    formatRate(t, sampleRate, channels, language),
  ]
}

interface SampleListProps {
  items: readonly SampleItem[]
  chosenId: string | undefined
  onChoose: (id: string) => void
  /** Ticked Library samples, by id. */
  ticked: ReadonlySet<string>
  onTick: (ids: string[], on: boolean) => void
  audition: AuditionController
  /** Plays the item: its slot, trimmed, else the Library sample. */
  onPlay: (item: SampleItem) => void
  onFavourite: (slot: SlotNumber) => void
  tags: readonly TagCount[]
  onTag: (sampleId: string, tag: string, on: boolean) => Promise<number>
  /** How many Sets use each Library sample, when that's known. */
  usedIn: ReadonlyMap<string, number> | undefined
  /** The radio group's name. */
  name: string
}

/** What `audition` says while the item plays. */
const playKey = (item: SampleItem) =>
  item.row ? `slot:${item.row.slot}` : `sample:${item.sample?.id}`

export function SampleList({
  items,
  chosenId,
  onChoose,
  ticked,
  onTick,
  audition,
  onPlay,
  onFavourite,
  tags,
  onTag,
  usedIn,
  name,
}: SampleListProps) {
  const { t, i18n } = useTranslation()
  // The tick box that's the list's one tab stop, by index among those with one.
  const [tickFocus, setTickFocus] = useState(0)
  const tickBoxes = useRef<(HTMLInputElement | null)[]>([])
  const tickable = items.filter((item) => item.sample)
  const tickStop = Math.min(tickFocus, tickable.length - 1)

  const moveTick = (event: KeyboardEvent, index: number) => {
    const last = tickable.length - 1
    const to = {
      ArrowDown: Math.min(index + 1, last),
      ArrowUp: Math.max(index - 1, 0),
      Home: 0,
      End: last,
    }[event.key]
    if (to === undefined) return
    event.preventDefault()
    setTickFocus(to)
    tickBoxes.current[to]?.focus()
  }

  return (
    <fieldset>
      <legend className="sr-only">{t('samples.list')}</legend>
      <ul
        // Two columns read down one and then the next, so the rows are counted out.
        style={{ '--rows': Math.ceil(items.length / 2) } as CSSProperties}
        className="grid gap-1.5 lg:grid-flow-col lg:grid-cols-2 lg:grid-rows-[repeat(var(--rows),auto)]"
      >
        {items.map((item) => {
          const { sample, row } = item
          const chosen = item.id === chosenId
          const playing = audition.state.playing === playKey(item)
          const tickIndex = sample ? tickable.indexOf(item) : -1
          const label = withoutWav(item.name)
          const keys = row?.kitKeys.map(kitKeyName).join(' ') ?? ''
          const meta = [
            ...(sample?.role ? [t(`roles.${sample.role}`)] : []),
            ...itemFormat(t, item, i18n.language),
            ...(sample && usedIn
              ? [t('library.usedIn', { count: usedIn.get(sample.id) ?? 0 })]
              : []),
          ]
          return (
            <li
              key={`${row?.slot ?? ''} ${sample?.id ?? ''}`}
              className={cn(
                'group relative flex min-w-0 items-center gap-2 rounded-sm border py-1 pr-1 pl-2 transition-colors has-[[data-tile]:focus-visible]:outline-2 has-[[data-tile]:focus-visible]:outline-offset-2 has-[[data-tile]:focus-visible]:outline-glow has-[[data-tile]:focus-visible]:outline-solid',
                chosen
                  ? 'border-accent bg-accent/10'
                  : playing
                    ? 'border-border-strong bg-raised'
                    : 'border-border bg-surface hover:border-border-strong hover:bg-raised',
              )}
            >
              {sample ? (
                <input
                  ref={(element) => {
                    tickBoxes.current[tickIndex] = element
                  }}
                  type="checkbox"
                  className="relative z-10 size-4 shrink-0 accent-accent"
                  aria-label={t('library.tick', { name: sample.name })}
                  tabIndex={tickIndex === tickStop ? 0 : -1}
                  checked={ticked.has(sample.id)}
                  onFocus={() => setTickFocus(tickIndex)}
                  onKeyDown={(event) => moveTick(event, tickIndex)}
                  onChange={(event) => onTick([sample.id], event.target.checked)}
                />
              ) : (
                // A slot whose file isn't a Library sample has nothing to tick; the space stays.
                <span aria-hidden className="size-4 shrink-0" />
              )}
              <AuditionButton
                className="z-10"
                playing={playing}
                label={t('library.audition', { name: label })}
                onPlay={() => onPlay(item)}
                onStop={audition.actions.stop}
              />
              <label className="flex min-w-0 flex-1 cursor-pointer items-baseline gap-2 after:absolute after:inset-0 after:content-['']">
                <input
                  type="radio"
                  data-tile
                  name={name}
                  aria-label={
                    row ? t('samples.chooseSlot', { slot: row.slot, name: label }) : label
                  }
                  className="sr-only"
                  checked={chosen}
                  onChange={() => onChoose(item.id)}
                />
                <span className="relative z-1 w-7 shrink-0 font-mono text-xs text-muted-foreground">
                  {row?.slot}
                </span>
                {/* Over the tile-wide overlay, so the name itself takes a click as well. */}
                <span className="relative z-1 flex min-w-0 flex-1 flex-col">
                  <span className="truncate text-sm font-medium text-heading" title={item.name}>
                    {label}
                  </span>
                  <span className="truncate text-xs text-muted-foreground">{meta.join(' · ')}</span>
                </span>
              </label>
              <p className="w-12 shrink-0 truncate text-right font-mono text-[11px] text-glow">
                <span className="sr-only">
                  {keys ? t('kit.onKeys', { keys }) : row ? t('kit.offKeys') : ''}
                </span>
                <span aria-hidden title={keys || undefined}>
                  {keys}
                </span>
              </p>
              {sample && (
                <TagsPopover
                  targets={[sample]}
                  tags={tags}
                  onTag={(tag, on) => onTag(sample.id, tag, on)}
                  label={t('tagPicker.title', { name: sample.name })}
                  variant="quiet"
                  // Shown on the chosen tile, and on others under the pointer or while open; only
                  // the chosen tile's is a tab stop.
                  className={cn(
                    'relative z-10 shrink-0 px-2',
                    !chosen &&
                      'opacity-0 group-hover:opacity-100 focus-visible:opacity-100 aria-expanded:opacity-100',
                  )}
                  triggerProps={{ tabIndex: chosen ? 0 : -1 }}
                />
              )}
              {row ? (
                <Button
                  variant="quiet"
                  className="relative z-10 px-1.5"
                  aria-pressed={row.favourite}
                  aria-label={t('patches.favourite', { name: label })}
                  icon={
                    <Star
                      size={16}
                      aria-hidden
                      className={row.favourite ? 'fill-glow text-glow' : 'text-muted-foreground'}
                    />
                  }
                  onClick={() => onFavourite(row.slot)}
                />
              ) : (
                // Only a slot can be starred; the space stays so the columns line up.
                <span aria-hidden className="w-7 shrink-0" />
              )}
            </li>
          )
        })}
      </ul>
    </fieldset>
  )
}
