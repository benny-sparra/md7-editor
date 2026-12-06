/**
 * The DX7 libraries' collections and banks, down the side as the MD-7 patches' banks are, with the
 * same lettering, counts and accent edge beside the chosen row. Each collection folds its banks
 * away, so this is a tree: one tab stop, Up and Down move between the rows shown, Right opens a
 * collection or steps into it, Left closes it or steps out of a bank, Home and End go to the ends,
 * and Enter, Space or a click chooses. Each row counts what choosing it would show, so while
 * searching the counts say where the matches are. Choosing a collection opens it too; the chevron only opens
 * and closes. A chosen bank's collection is always open when the bank is chosen.
 */
import { ChevronRight } from 'lucide-react'
import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react'
import { useTranslation } from 'react-i18next'

import type { LibraryBank, LibraryGroup } from '@/lib/patches/library/types'
import { cn } from '@/lib/utils'

/** What the table shows: every voice, one collection's or one bank's. */
export type LibraryPlace =
  { kind: 'all' } | { kind: 'group'; id: string } | { kind: 'bank'; id: string; group: string }

interface Row {
  key: string
  place: LibraryPlace
  label: string
  size: number
  level: 1 | 2
  /** A collection's open state; absent for All and the banks. */
  open?: boolean
  setSize: number
  position: number
}

const keyOf = (place: LibraryPlace) => (place.kind === 'all' ? 'all' : `${place.kind}-${place.id}`)

export function LibrarySidebar({
  groups,
  banks,
  sizes,
  counts,
  matched,
  value,
  onChoose,
}: {
  groups: readonly LibraryGroup[]
  banks: readonly LibraryBank[]
  /** Listed voices by bank id and by group id: a bank with none is never shown. */
  sizes: ReadonlyMap<string, number>
  /** Voices that pass the search and filters, by bank id and group id: the counts shown. */
  counts: ReadonlyMap<string, number>
  /** Voices that pass the search and filters in every bank. */
  matched: number
  value: LibraryPlace
  onChoose: (place: LibraryPlace) => void
}) {
  const { t, i18n } = useTranslation()
  const idBase = useId()
  const tree = useRef<HTMLDivElement>(null)
  const chosen = keyOf(value)
  const chosenGroup = value.kind === 'bank' ? value.group : null
  const [opened, setOpened] = useState<ReadonlySet<string>>(
    () => new Set(chosenGroup ? [chosenGroup] : []),
  )
  // A bank chosen from elsewhere opens its collection, so the chosen row is always in sight.
  const [shownFor, setShownFor] = useState(chosenGroup)
  if (shownFor !== chosenGroup) {
    setShownFor(chosenGroup)
    if (chosenGroup && !opened.has(chosenGroup)) setOpened(new Set([...opened, chosenGroup]))
  }
  const [focused, setFocused] = useState(chosen)

  const rows: Row[] = [
    {
      key: 'all',
      place: { kind: 'all' },
      label: t('patches.allBanks'),
      size: matched,
      level: 1,
      setSize: groups.length + 1,
      position: 1,
    },
  ]
  groups.forEach((group, index) => {
    const open = opened.has(group.id)
    rows.push({
      key: `group-${group.id}`,
      place: { kind: 'group', id: group.id },
      label: group.name,
      size: counts.get(group.id) ?? 0,
      level: 1,
      open,
      setSize: groups.length + 1,
      position: index + 2,
    })
    if (!open) return
    // A bank with nothing listed (every voice a copy from another bank) has nothing to show.
    const inGroup = banks.filter((bank) => bank.group === group.id && (sizes.get(bank.id) ?? 0) > 0)
    inGroup.forEach((bank, at) =>
      rows.push({
        key: `bank-${bank.id}`,
        place: { kind: 'bank', id: bank.id, group: group.id },
        label: bank.name,
        size: counts.get(bank.id) ?? 0,
        level: 2,
        setSize: inGroup.length,
        position: at + 1,
      }),
    )
  })
  const keys = rows.map((row) => row.key)
  // The row that takes Tab: the one last moved to, else the chosen one, else its collection.
  const tabbable = keys.includes(focused)
    ? focused
    : keys.includes(chosen)
      ? chosen
      : chosenGroup
        ? `group-${chosenGroup}`
        : 'all'

  const rowId = (key: string) => `${idBase}-${key}`
  // Keeps focus on the row moved to while it is in the tree; a click elsewhere leaves it alone.
  useEffect(() => {
    if (tree.current?.contains(document.activeElement))
      document.getElementById(`${idBase}-${focused}`)?.focus()
  }, [idBase, focused])

  const setOpen = (group: string, open: boolean) => {
    const next = new Set(opened)
    if (open) next.add(group)
    else next.delete(group)
    setOpened(next)
  }
  const choose = (row: Row) => {
    setFocused(row.key)
    if (row.place.kind === 'group') setOpen(row.place.id, true)
    onChoose(row.place)
  }

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const at = keys.indexOf(tabbable)
    const row = rows[at]
    let next: string | undefined
    if (event.key === 'ArrowDown') next = keys[Math.min(at + 1, keys.length - 1)]
    else if (event.key === 'ArrowUp') next = keys[Math.max(at - 1, 0)]
    else if (event.key === 'Home') next = keys[0]
    else if (event.key === 'End') next = keys[keys.length - 1]
    else if (event.key === 'ArrowRight') {
      if (row.place.kind === 'group' && !row.open) setOpen(row.place.id, true)
      else if (row.open) next = keys[at + 1]
    } else if (event.key === 'ArrowLeft') {
      if (row.place.kind === 'group' && row.open) setOpen(row.place.id, false)
      else if (row.place.kind === 'bank') next = `group-${row.place.group}`
    } else if (event.key === 'Enter' || event.key === ' ') choose(row)
    else return
    event.preventDefault()
    if (next !== undefined) {
      setFocused(next)
      document.getElementById(rowId(next))?.focus()
    }
  }

  return (
    <div
      ref={tree}
      role="tree"
      tabIndex={-1}
      aria-label={t('patches.library.banks')}
      onKeyDown={onKeyDown}
      className="flex flex-col border-r border-border-strong"
    >
      {rows.map((row) => {
        const selected = row.key === chosen
        return (
          // The tree takes the keys for its rows, which hold focus by roving tabindex.
          // oxlint-disable-next-line jsx-a11y/click-events-have-key-events
          <div
            key={row.key}
            id={rowId(row.key)}
            role="treeitem"
            aria-level={row.level}
            aria-setsize={row.setSize}
            aria-posinset={row.position}
            aria-selected={selected}
            aria-expanded={row.open}
            tabIndex={row.key === tabbable ? 0 : -1}
            onClick={() => choose(row)}
            onFocus={() => setFocused(row.key)}
            className={cn(
              'relative flex cursor-pointer items-baseline gap-1 py-1.5 pr-3 font-display text-xs font-semibold tracking-[0.12em] uppercase transition-colors',
              row.level === 2 ? 'pl-8' : row.open === undefined ? 'pl-3' : 'pl-1',
              selected ? 'text-heading' : 'text-muted-foreground hover:text-heading',
            )}
          >
            {row.open !== undefined && (
              // A pointer shortcut for Right and Left; the row says it's expanded to everyone else.
              <span
                aria-hidden
                title={t(`patches.library.${row.open ? 'hideBanks' : 'showBanks'}`, {
                  name: row.label,
                })}
                onClick={(event) => {
                  event.stopPropagation()
                  setFocused(row.key)
                  if (row.place.kind === 'group') setOpen(row.place.id, !row.open)
                }}
                className="-my-1 flex size-5 shrink-0 items-center justify-center self-center rounded-xs hover:bg-raised"
              >
                <ChevronRight
                  size={14}
                  className={cn('motion-safe:transition-transform', row.open && 'rotate-90')}
                />
              </span>
            )}
            <span className="min-w-0 flex-1">{row.label}</span>
            <span className="ml-1.5 font-mono font-normal tracking-normal opacity-70">
              {row.size.toLocaleString(i18n.resolvedLanguage)}
            </span>
            {selected && (
              <span aria-hidden className="absolute inset-y-0 -right-0.5 w-[3px] bg-accent" />
            )}
          </div>
        )
      })}
    </div>
  )
}
