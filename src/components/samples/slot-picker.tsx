/**
 * Chooses what goes in a slot, in a modal: pick a sample from the library or a WAV already on the
 * card, then Assign. The choices are one radio group, so the arrow keys move through both lists.
 */
import { Check, HardDrive, Library, X } from 'lucide-react'
import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'

import type { SetController } from '@/hooks/use-set'
import type { SlotsActions } from '@/hooks/use-slots'
import type { SlotNumber } from '@/lib/card/types'
import type { LibrarySample } from '@/lib/workspace/types'
import { formatSeconds } from '@/components/format'
import { Button, inputClass } from '@/components/ui/controls'
import { cn } from '@/lib/utils'
import { AuditionButton } from './audition-button'
import type { AuditionController } from './types'

interface SlotPickerProps {
  set: SetController
  slot: SlotNumber
  replacing: boolean
  samples: LibrarySample[]
  actions: SlotsActions
  audition: AuditionController
  onDone: () => void
}

type Choice = { kind: 'library'; id: string } | { kind: 'card'; path: string }

const choiceKey = (choice: Choice) =>
  choice.kind === 'library' ? `library:${choice.id}` : `card:${choice.path}`

export function SlotPicker({
  set,
  slot,
  replacing,
  samples,
  actions,
  audition,
  onDone,
}: SlotPickerProps) {
  const { t, i18n } = useTranslation()
  const id = useId()
  const ref = useRef<HTMLDialogElement>(null)
  const [filter, setFilter] = useState('')
  const [busy, setBusy] = useState(false)
  const [chosen, setChosen] = useState<Choice | null>(null)
  const filterRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    const dialog = ref.current
    if (!dialog || dialog.open) return
    if (dialog.showModal) dialog.showModal()
    else dialog.setAttribute('open', '')
    // The filter takes focus first, so typing narrows the lists straight away.
    filterRef.current?.focus()
  }, [])

  const match = (text: string) => text.toLowerCase().includes(filter.toLowerCase())
  // The files the active Set already uses, which it can share with another slot.
  const wavs = set.state.entries.filter(
    (entry) =>
      entry.kind === 'file' &&
      /\.wav$/i.test(entry.path) &&
      !entry.path.split('/').some((part) => part.startsWith('.')) &&
      match(entry.path),
  )
  const library = samples.filter((sample) => match(sample.name))
  const shownKeys = new Set([
    ...library.map((sample) => `library:${sample.id}`),
    ...wavs.map((entry) => `card:${entry.path}`),
  ])
  // A choice the filter hides can't be assigned, so the button waits for a visible one.
  const pick = chosen && shownKeys.has(choiceKey(chosen)) ? chosen : null

  const { playing } = audition.state
  const store = set.state.source

  /** Runs on every way out (the X, Escape, an assign), so a preview doesn't outlive the picker. */
  const finish = () => {
    if (playing?.startsWith('file:') || playing?.startsWith('sample:')) audition.actions.stop()
    onDone()
  }

  const close = () => {
    ref.current?.close?.()
    finish()
  }

  const assign = async (choice: Choice | null) => {
    if (!choice || busy) return
    setBusy(true)
    const ok =
      choice.kind === 'library'
        ? await actions.assignSample(slot, choice.id)
        : await actions.assign(slot, choice.path)
    setBusy(false)
    if (ok) close()
  }

  const option = (choice: Choice, name: string, content: ReactNode) => {
    const key = choiceKey(choice)
    const checked = pick !== null && choiceKey(pick) === key
    const playKey = choice.kind === 'library' ? `sample:${choice.id}` : `file:${choice.path}`
    return (
      <div
        key={key}
        className={cn(
          'flex items-center gap-1 rounded-sm pl-1',
          checked ? 'bg-raised' : 'hover:bg-raised',
        )}
      >
        <AuditionButton
          playing={playing === playKey}
          label={t('picker.play', { name })}
          onPlay={() =>
            void (choice.kind === 'library'
              ? audition.actions.playSample(choice.id)
              : store && audition.actions.playFile(store, choice.path))
          }
          onStop={audition.actions.stop}
        />
        {/* A double-click assigns straight away, as Enter does on the radio below. */}
        {/* oxlint-disable-next-line jsx-a11y/no-noninteractive-element-interactions */}
        <label
          onDoubleClick={() => void assign(choice)}
          className="flex min-w-0 flex-1 cursor-pointer items-center justify-between gap-2 rounded-sm px-2 py-1.5 text-sm has-focus-visible:outline-2 has-focus-visible:outline-glow"
        >
          <input
            type="radio"
            name={`${id}-choice`}
            className="sr-only"
            checked={checked}
            disabled={busy}
            onChange={() => setChosen(choice)}
            onKeyDown={(event) => {
              if (event.key !== 'Enter') return
              event.preventDefault()
              void assign(choice)
            }}
          />
          {content}
          {checked && (
            <Check size={14} aria-hidden className="shrink-0 text-glow motion-safe:animate-tick" />
          )}
        </label>
      </div>
    )
  }

  const heading = (icon: ReactNode, text: string) => (
    <legend className="mb-1 flex items-center gap-2 font-display text-[11px] tracking-[0.14em] text-muted-foreground uppercase">
      {icon}
      {text}
    </legend>
  )

  return (
    <dialog
      ref={ref}
      aria-labelledby={`${id}-title`}
      onClose={finish}
      // A click on the backdrop closes it, as Escape does (Chromium's light dismiss).
      {...{ closedby: 'any' }}
      className="m-auto w-[min(52rem,calc(100vw-1rem))] rounded-sm border border-black/60 bg-surface p-0 text-foreground shadow-[0_18px_40px_rgb(0_0_0/0.55)] backdrop:bg-black/60"
    >
      <div className="flex items-center gap-2 border-b border-border chrome py-1.5 pr-1.5 pl-4">
        <h2 id={`${id}-title`} className="text-base text-chrome-ink">
          {replacing ? t('picker.replaceTitle', { slot }) : t('picker.assignTitle', { slot })}
        </h2>
        <Button
          variant="quietOnChrome"
          className="ml-auto px-1.5"
          aria-label={t('common.close')}
          icon={<X size={16} aria-hidden />}
          onClick={close}
        />
      </div>

      <div className="flex flex-col gap-3 p-4">
        {replacing && <p className="text-sm">{t('picker.replaceHint')}</p>}
        <input
          ref={filterRef}
          type="search"
          aria-label={t('picker.filter')}
          placeholder={t('picker.filter')}
          className={cn(inputClass, 'w-full')}
          value={filter}
          onChange={(event) => setFilter(event.target.value)}
        />
        <div className="grid gap-4 md:grid-cols-2">
          <fieldset className="min-w-0">
            {heading(<Library size={14} aria-hidden />, t('picker.library'))}
            {library.length === 0 ? (
              <p className="px-2 py-1.5 text-sm text-muted-foreground">
                {t('picker.libraryEmpty')}
              </p>
            ) : (
              <div className="flex h-72 flex-col gap-0.5 overflow-y-auto rounded-sm bg-well p-1">
                {library.map((sample) =>
                  option(
                    { kind: 'library', id: sample.id },
                    sample.name,
                    <>
                      <span className="truncate text-heading">{sample.name}</span>
                      <span className="shrink-0 font-mono text-xs text-muted-foreground">
                        {formatSeconds(
                          t,
                          sample.md7.info.frames,
                          sample.md7.info.sampleRate,
                          i18n.language,
                        )}
                      </span>
                    </>,
                  ),
                )}
              </div>
            )}
          </fieldset>
          <fieldset className="min-w-0">
            {heading(<HardDrive size={14} aria-hidden />, t('picker.onCard'))}
            {wavs.length === 0 ? (
              <p className="px-2 py-1.5 text-sm text-muted-foreground">{t('picker.cardEmpty')}</p>
            ) : (
              <div className="flex h-72 flex-col gap-0.5 overflow-y-auto rounded-sm bg-well p-1">
                {wavs.map((entry) =>
                  option(
                    { kind: 'card', path: entry.path },
                    entry.path,
                    <span className="truncate font-mono text-heading" title={entry.path}>
                      {entry.path}
                    </span>,
                  ),
                )}
              </div>
            )}
          </fieldset>
        </div>
      </div>

      <div className="flex items-center justify-end gap-2 border-t border-border px-4 py-3">
        <Button
          variant="primary"
          face="display"
          onClick={() => void assign(pick)}
          disabled={!pick || busy}
          aria-describedby={pick ? undefined : `${id}-why`}
        >
          {replacing ? t('picker.replace') : t('picker.assign')}
        </Button>
        {!pick && (
          <span id={`${id}-why`} className="sr-only">
            {t('picker.pickFirst')}
          </span>
        )}
      </div>
    </dialog>
  )
}
