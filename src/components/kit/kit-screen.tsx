/**
 * F3: assign the 13 keys (C4–C5) to slots (docs/v1-spec.md §6), laid out as the Synth screen is:
 * the chosen key's sample over the key bed, with the editor that slides out under them, then the
 * list of slots. Pick a key, then click a tile to put it there, or drag a tile onto any key. An
 * audio file from the computer joins the list, by way of the Library. The tabs, tag select and
 * favourites switch filter the list, and the search narrows it by slot number, name or path.
 */
import { Star, Upload } from 'lucide-react'
import {
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type CSSProperties,
  type DragEvent,
} from 'react'
import { useTranslation } from 'react-i18next'

import { useAudition } from '@/hooks/use-audition'
import type { SetController } from '@/hooks/use-set'
import { useComputerKeys } from '@/hooks/use-computer-keys'
import { useKit } from '@/hooks/use-kit'
import { useKitFill, type FillSource } from '@/hooks/use-kit-fill'
import { useKitFileImport } from '@/hooks/use-kit-file-import'
import { useKitPlayer } from '@/hooks/use-kit-player'
import { useSetSamples } from '@/hooks/use-set-samples'
import type { MonitorActions, MonitorState } from '@/hooks/use-monitor'
import { usePadRipples } from '@/hooks/use-pad-ripples'
import { usePeaks } from '@/hooks/use-peaks'
import { useSlots, type SlotsState } from '@/hooks/use-slots'
import { KIT_FIRST_NOTE, KIT_KEYS, type SlotNumber } from '@/lib/card/types'
import { CC_ALL_NOTES_OFF } from '@/lib/midi/parse'
import { matchesEveryWord, searchWords } from '@/lib/text-search'
import { peaksPath } from '@/lib/wav/peaks'
import {
  crateValue,
  inTagCrate,
  parseCrateValue,
  tagCrates,
  type TagCrate,
} from '@/lib/workspace/tag-crates'
import { cn } from '@/lib/utils'
import { AUDIO_ACCEPT } from '@/lib/workspace/sample-bundle'
import { NeedsSet } from '@/components/sets/needs-set'
import { ScreenLoading } from '@/components/shell/screen-loading'
import { errorMessage, kitKeyName } from '@/components/messages'
import { AuditionButton } from '@/components/samples/audition-button'
import { Button, inputClass, Panel } from '@/components/ui/controls'
import { DiscIcon } from '@/components/ui/disc'
import { Rocker } from '@/components/ui/rocker'
import { RowMenu } from '@/components/ui/row-menu'
import { Switch } from '@/components/ui/switch'
import { Toast, useDismissable } from '@/components/ui/toast'
import { KeyRipple } from '@/components/device/key-ripple'
import { Md7Device, keyCapClass } from '@/components/device/md7-device'
import { NowPlaying, SampleArt, SampleLine } from '@/components/patches/now-playing'
import { TagsDialog } from '@/components/samples/tags-dialog'
import { TrimEditor } from '@/components/samples/trim-editor'
import { PadTags } from './pad-tags'

const SLOT_MIME = 'application/x-md7-slot'
/** Where Swap takes samples from. */
const WHOLE_LIBRARY: FillSource = { tags: [], notTags: [] }
const CRATES = ['all', 'unused'] as const
type Crate = (typeof CRATES)[number]
/** Waveform columns on a tile. */
const TILE_BUCKETS = 32

type SlotRow = SlotsState['rows'][number]

const withoutWav = (name: string) => name.replace(/\.wav$/i, '')

/** A sample name for a key cap: no `.wav`, and free to wrap after each underscore. */
function keyLabel(name: string | null | undefined) {
  if (name == null) return undefined
  return withoutWav(name)
    .split('_')
    .flatMap((part, index) => (index === 0 ? [part] : [<wbr key={index} />, `_${part}`]))
}

interface KitScreenProps {
  set: SetController
  monitor: MonitorState
  /** Hears each MIDI message as it arrives, for playing along. */
  subscribeMidi: MonitorActions['subscribe']
}

export function KitScreen(props: KitScreenProps) {
  const { t } = useTranslation()
  // The Kit edits the active Set; the card only matters when it's applied.
  if (props.set.state.status === 'loading') {
    return <ScreenLoading />
  }
  if (props.set.state.status === 'none') {
    return (
      <div className="flex flex-col gap-4">
        <h2 className="sr-only">{t('kit.title')}</h2>
        <NeedsSet />
      </div>
    )
  }
  return <KitEditor {...props} />
}

/** A tile's waveform, drawn once the slot's file has been read. */
function TileWave({ set, row }: { set: SetController; row: SlotRow & { record: object } }) {
  const { peaks, failed } = usePeaks(set, row.record, row.wav, TILE_BUCKETS)
  return (
    <svg
      aria-hidden
      viewBox={`0 0 ${TILE_BUCKETS} 100`}
      preserveAspectRatio="none"
      className="h-6 w-16 shrink-0 text-glow"
    >
      {peaks && !failed ? (
        <path d={peaksPath(peaks)} stroke="currentColor" strokeWidth={0.6} fill="none" />
      ) : (
        <path d={`M0 50H${TILE_BUCKETS}`} stroke="currentColor" strokeWidth={1} opacity={0.4} />
      )}
    </svg>
  )
}

function KitEditor({ set, monitor, subscribeMidi }: KitScreenProps) {
  const { t, i18n } = useTranslation()
  const kit = useKit(set)
  const slots = useSlots(set)
  const audition = useAudition()
  const [auditionError, dismissAuditionError] = useDismissable(audition.state.error)
  const [slotError, dismissSlotError] = useDismissable(slots.state.error)
  const [selected, setSelected] = useState(0)
  const [dropTarget, setDropTarget] = useState<number | null>(null)
  const [dragging, setDragging] = useState(false)
  // Each assignment bumps the count, which replays the landing flash on that key.
  const [landed, setLanded] = useState<{ key: number; count: number } | null>(null)
  const [crate, setCrate] = useState<Crate>('all')
  const [favouritesOnly, setFavouritesOnly] = useState(false)
  // A tag or role the crate is narrowed to (docs/plan/tagging.md §8), as the select's value.
  const [tagCrateValue, setTagCrateValue] = useState('')
  const setSamples = useSetSamples(set)
  const [query, setQuery] = useState('')
  const fill = useKitFill(set, slots.actions)
  const [swapNote, setSwapNote] = useState<{ text: string; tone?: 'error' } | null>(null)
  // The sample whose tags are open from a key's menu, and the key's name for the title.
  const [tagging, setTagging] = useState<{ sampleId: string; name: string } | null>(null)
  // Counts the times a sample was tagged elsewhere, so the chosen pad's tags are read again.
  const [tagged, setTagged] = useState(0)
  const [editorOpen, setEditorOpen] = useState(false)
  // The open editor's close, which asks first about an unsaved edit.
  const closeEditor = useRef<() => void>(null)
  // What to do once the editor has agreed to let its edit go.
  const leaving = useRef<(() => void) | null>(null)
  // Whether it had an unsaved edit to ask about first.
  const asked = useRef(false)
  const editButton = useRef<HTMLButtonElement>(null)
  const listTitleId = useId()
  const cratesId = useId()
  const emptyId = useId()
  const fileInput = useRef<HTMLInputElement>(null)
  const { pads } = kit.state
  const pad = pads[selected]
  const store = set.state.source
  const connected = monitor.connection === 'connected'
  const player = useKitPlayer(store, pads, connected)
  const [playerError, dismissPlayerError] = useDismissable(player.error)
  const { ripples, strike } = usePadRipples(pads, monitor.monitor.octave, subscribeMidi)

  /** Tags… in a key's menu, which needs the key's file to be a Library sample. */
  const tagsItem = (file: string, name: string | null) => {
    const sampleId = set.state.files[file.toLowerCase()]
    return sampleId
      ? {
          label: t('tagPicker.button'),
          onSelect: () => setTagging({ sampleId, name: name ?? file }),
        }
      : {
          label: t('tagPicker.button'),
          disabled: true,
          description: t('tagPicker.notInLibrary'),
          onSelect: () => {},
        }
  }

  const used = slots.state.rows.filter((row): row is SlotRow & { record: object } =>
    Boolean(row.record),
  )
  const crates: Record<Crate, typeof used> = {
    all: used,
    unused: used.filter((row) => row.kitKeys.length === 0),
  }
  /** The Library sample behind a slot, if its file is one. */
  const sampleOf = (row: (typeof used)[number]) => {
    const id = set.state.files[row.record.file.toLowerCase()]
    return id === undefined ? undefined : setSamples.samples.get(id)
  }
  const crateOptions = tagCrates(used.flatMap((row) => sampleOf(row) ?? []))
  const tagCrateOptions = [
    ...crateOptions.tags.map(({ tag }) => crateValue({ kind: 'tag', tag })),
    ...crateOptions.roles.map(({ role }) => crateValue({ kind: 'role', role })),
  ]
  // A tag no slot carries any longer, after an untag, narrows nothing.
  const tagCrate: TagCrate | null = tagCrateOptions.includes(tagCrateValue)
    ? parseCrateValue(tagCrateValue)
    : null
  const tagCrateName = (narrow: TagCrate) =>
    narrow.kind === 'tag' ? narrow.tag : t(`roles.${narrow.role}`)
  const starred = crates[crate].filter((row) => !favouritesOnly || row.favourite)
  const inCrate = starred.filter((row) => !tagCrate || inTagCrate(sampleOf(row), tagCrate))
  const words = searchWords(query)
  const shown = inCrate.filter((row) =>
    matchesEveryWord(words, [String(row.slot), row.displayName, row.record.file]),
  )

  const play = (key: number) => {
    const record = pads[key]?.record
    if (!record || !store) return
    strike(key)
    void audition.actions.playSlot(store, record)
  }
  // The chosen pad's slot, when something is in it.
  const chosen = used.find((row) => row.slot === pad.slot)
  const chosenSample = chosen && set.state.files[chosen.record.file.toLowerCase()]
  const editing = editorOpen && chosen !== undefined
  /**
   * Does something that may change what the open editor shows. An unsaved edit asks first, and
   * nothing happens unless it's let go.
   */
  const leaveEditor = (then: () => void) => {
    if (!editing || !closeEditor.current) return then()
    leaving.current = then
    asked.current = false
    closeEditor.current()
    // With nothing to ask about, it has closed already.
    asked.current = leaving.current !== null
  }
  const onEditorClose = () => {
    const then = leaving.current
    leaving.current = null
    if (then) {
      // The editor stays out, on whatever is chosen next, unless an edit was discarded.
      if (asked.current) setEditorOpen(false)
      then()
    } else {
      setEditorOpen(false)
      editButton.current?.focus()
    }
  }
  const select = (key: number) => {
    if (key === selected) return
    if (pads[key].slot === pad.slot) setSelected(key)
    else leaveEditor(() => setSelected(key))
  }
  /** Changes what's on a key, which the editor only minds when it's the chosen one. */
  const change = (key: number, then: () => void) => (key === selected ? leaveEditor(then) : then())
  const clear = (key: number) => change(key, () => kit.actions.clear(key))
  const assign = (key: number, slot: SlotNumber) => {
    if (pads[key].slot === slot) return
    change(key, () => {
      kit.actions.assign(key, slot)
      setLanded((current) => ({ key, count: (current?.count ?? 0) + 1 }))
    })
  }
  // Null until an upload finishes; then how many new samples it brought.
  const [uploaded, setUploaded] = useState<number | null>(null)
  const onUploaded = useCallback((count: number) => {
    setUploaded(count)
    // Show the whole list, so what arrived isn't hidden by a filter.
    setCrate('all')
    setFavouritesOnly(false)
    setTagCrateValue('')
    setQuery('')
  }, [])
  const fileImport = useKitFileImport(set, slots.actions, onUploaded)
  const [importError, dismissImportError] = useDismissable(fileImport.error)
  // The computer keyboard plays a key as clicking it does: it picks the key and plays it.
  const typing = useComputerKeys((key) => {
    select(key)
    play(key)
  })
  const deviceOctave = monitor.monitor.heldKeys.at(-1)?.octave
  const signed = new Intl.NumberFormat(i18n.language, { signDisplay: 'exceptZero' })
  const selectedName =
    pad.displayName ?? (pad.slot === null ? t('kit.empty') : t('kit.missing', { slot: pad.slot }))
  const selectedNote = kitKeyName(selected)

  // Play the kit as the MD-7 would (spec §6): straight from each message, so no tap is lost
  // between renders. Keys outside C4–C5 (octave shift) play nothing here.
  const { noteOn, noteOff, stopAll } = player.actions
  useEffect(() => {
    if (!connected) return
    const unsubscribe = subscribeMidi((event) => {
      if (event.type === 'cc' && event.controller === CC_ALL_NOTES_OFF) stopAll()
      if (event.type !== 'note-on' && event.type !== 'note-off') return
      const key = event.note - KIT_FIRST_NOTE
      if (key < 0 || key >= KIT_KEYS) return
      if (event.type === 'note-on') noteOn(key, event.velocity)
      else noteOff(key)
    })
    return () => {
      unsubscribe()
      stopAll()
    }
  }, [connected, subscribeMidi, noteOn, noteOff, stopAll])

  const onDrop = (key: number, event: DragEvent) => {
    event.preventDefault()
    setDropTarget(null)
    setDragging(false)
    const slot = Number(event.dataTransfer.getData(SLOT_MIME))
    if (used.some((row) => row.slot === slot)) {
      // One question at most: a drop on another key leaves the chosen one, then fills that.
      if (key === selected) assign(key, slot)
      else
        leaveEditor(() => {
          kit.actions.assign(key, slot)
          setLanded((current) => ({ key, count: (current?.count ?? 0) + 1 }))
          setSelected(key)
        })
    }
  }

  const swap = async (key: number) => {
    setSwapNote(null)
    const role = fill.roleOf(key)
    const outcome = await fill.swap(key, WHOLE_LIBRARY)
    if (outcome === null) return
    if (typeof outcome === 'string') {
      setSwapNote({
        tone: 'error',
        text:
          outcome === 'kit.swap-no-other' && role
            ? t('kitFill.swapNoOther', {
                role: t(`roles.${role}`),
                source: t('kitFill.everything'),
              })
            : t('kitFill.notEnoughSlots'),
      })
    } else if ('error' in outcome) {
      setSwapNote({ tone: 'error', text: errorMessage(t, outcome.error) })
    } else {
      setSwapNote({ text: t('kitFill.swapped', { name: outcome.name, note: kitKeyName(key) }) })
      setLanded((current) => ({ key, count: (current?.count ?? 0) + 1 }))
    }
  }

  const emptyCrate =
    used.length === 0
      ? t('kit.noSlots')
      : inCrate.length > 0
        ? t('kit.noMatch')
        : tagCrate && starred.length > 0
          ? t('tagCrates.none', { name: tagCrateName(tagCrate) })
          : favouritesOnly && crates[crate].length > 0
            ? t('kit.noFavourites')
            : t('kit.noUnused')

  return (
    <div className="flex flex-1 flex-col gap-4">
      <h2 className="sr-only">{t('kit.title')}</h2>
      {/* The open editor says it itself. */}
      {auditionError && !editing && (
        <Toast tone="error" onDismiss={dismissAuditionError}>
          {errorMessage(t, auditionError)}
        </Toast>
      )}
      {playerError && (
        <Toast tone="error" onDismiss={dismissPlayerError}>
          {errorMessage(t, playerError)}
        </Toast>
      )}
      {slotError && (
        <Toast tone="error" onDismiss={dismissSlotError}>
          {errorMessage(t, slotError.code)}
        </Toast>
      )}
      {importError && (
        <Toast tone="error" onDismiss={dismissImportError}>
          {importError === 'kit.not-enough-slots'
            ? t('kitFill.notEnoughSlots')
            : errorMessage(t, importError)}
        </Toast>
      )}
      {uploaded !== null && (
        <Toast onDismiss={() => setUploaded(null)} autoDismiss>
          {uploaded === 0 ? t('kit.alreadyInSet') : t('kit.uploaded')}
        </Toast>
      )}
      {swapNote && (
        <Toast
          {...(swapNote.tone ? { tone: swapNote.tone } : {})}
          onDismiss={() => setSwapNote(null)}
          autoDismiss={!swapNote.tone}
        >
          {swapNote.text}
        </Toast>
      )}
      <NowPlaying
        name={withoutWav(selectedName)}
        facts={[
          t('kit.now.pad', { note: selectedNote }),
          ...(chosen ? [t('kit.now.slot', { slot: chosen.slot })] : []),
        ]}
        art={chosen ? <SampleArt set={set} row={chosen} audition={audition} /> : <SampleLine />}
        tags={
          chosenSample && (
            <PadTags
              key={`${chosenSample} ${tagged}`}
              sampleId={chosenSample}
              name={selectedName}
              onTagged={setSamples.reload}
            />
          )
        }
        silent={null}
        favourite={chosen?.favourite ?? false}
        onFavourite={chosen ? () => void slots.actions.toggleFavourite(chosen.slot) : null}
        onStep={(by) => select((selected + by + KIT_KEYS) % KIT_KEYS)}
        stepLabels={{ previous: t('kit.now.previous'), next: t('kit.now.next') }}
        controls={
          // Below `sm` the keys would be too narrow for their names: the bed keeps its width and scrolls.
          <div className="overflow-x-auto">
            <Md7Device
              className="min-w-[34rem]"
              navigable
              controls={false}
              bare
              label={t('kit.pads')}
              screen={
                <>
                  <span>{selectedNote}</span>
                  <span className="truncate text-glow/70">{selectedName}</span>
                  {/* The octave the lit keys' colour stands for, while the device plays shifted. */}
                  {deviceOctave ? (
                    <span className="truncate text-glow/70">
                      {t('kit.screenOctave', { octave: signed.format(deviceOctave) })}
                    </span>
                  ) : null}
                </>
              }
              renderKey={(key, black) => {
                const item = pads[key]
                // The device's own key, wherever its octave is, else the computer's.
                const fromDevice = monitor.monitor.heldKeys.findLast((held) => held.key === key)
                const held = fromDevice !== undefined || typing.held.includes(key)
                const letter = typing.label(key)
                const target = selected === key || dropTarget === key
                const note = kitKeyName(key)
                return (
                  <div className="relative flex w-full min-w-0">
                    <KeyRipple ripple={ripples[key]} />
                    <button
                      type="button"
                      data-key={key}
                      aria-pressed={selected === key}
                      aria-label={t('kit.pad', {
                        note,
                        name:
                          item.displayName ??
                          (item.slot === null
                            ? t('kit.empty')
                            : t('kit.missing', { slot: item.slot })),
                      })}
                      aria-keyshortcuts={`${letter} Delete`}
                      onClick={() => {
                        select(key)
                        play(key)
                      }}
                      onKeyDown={(event) => {
                        if (event.key !== 'Delete' && event.key !== 'Backspace') return
                        event.preventDefault()
                        clear(key)
                      }}
                      onDragOver={(event) => {
                        if (!event.dataTransfer.types.includes(SLOT_MIME)) return
                        event.preventDefault()
                        setDropTarget(key)
                      }}
                      onDragLeave={() => setDropTarget(null)}
                      onDrop={(event) => onDrop(key, event)}
                      className={cn(
                        'relative flex h-28 w-full min-w-0 flex-col items-start justify-between p-1.5 text-left text-[11px] leading-tight outline-offset-2',
                        keyCapClass(black, held, item.slot === null, fromDevice?.octave),
                        target && 'outline-2 outline-glow outline-solid',
                        !target && dragging && 'outline-1 outline-glow/60 outline-dashed',
                      )}
                    >
                      {landed?.key === key && (
                        <span
                          key={landed.count}
                          aria-hidden
                          className="pointer-events-none absolute inset-0 rounded-[inherit] bg-glow/40 opacity-0 motion-safe:animate-land"
                        />
                      )}
                      <span className="font-mono opacity-70">{note}</span>
                      <span
                        className={cn(
                          'line-clamp-3 w-full break-words',
                          item.slot === null ? 'font-normal' : 'font-medium',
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
                      <kbd
                        aria-hidden
                        className="absolute right-1.5 bottom-1.5 font-mono opacity-70"
                      >
                        {letter}
                      </kbd>
                    </button>
                    {item.slot !== null && (
                      <div className="absolute top-0.5 right-0.5 z-10">
                        <RowMenu
                          label={t('kit.keyMenu', { note })}
                          variant="onKey"
                          size="icon"
                          className=""
                          // Only the chosen key's menu is a tab stop; the others open by pointer.
                          tabIndex={selected === key ? 0 : -1}
                          items={[
                            ...(item.record
                              ? [{ label: t('kit.audition'), onSelect: () => play(key) }]
                              : []),
                            ...(fill.roleOf(key)
                              ? [
                                  {
                                    label: t(`kitFill.swap.${fill.roleOf(key)!}`),
                                    onSelect: () => change(key, () => void swap(key)),
                                  },
                                ]
                              : []),
                            ...(item.record ? [tagsItem(item.record.file, item.displayName)] : []),
                            { label: t('kit.clear'), onSelect: () => clear(key) },
                          ]}
                        />
                      </div>
                    )}
                  </div>
                )
              }}
            />
          </div>
        }
        editLabel={t('kit.now.edit', { name: withoutWav(selectedName) })}
        noEditLabel={t('kit.now.nothing', { note: selectedNote })}
        editRef={editButton}
        editing={editing}
        onEdit={
          chosen
            ? () => {
                if (!editing) return setEditorOpen(true)
                leaving.current = null
                closeEditor.current?.()
              }
            : null
        }
      >
        {chosen && (
          <TrimEditor
            key={chosen.slot}
            set={set}
            record={chosen.record}
            wav={chosen.wav}
            rows={slots.state.rows}
            actions={slots.actions}
            audition={audition}
            onTagged={() => {
              setSamples.reload()
              setTagged((count) => count + 1)
            }}
            onClose={onEditorClose}
            // The row it slides out from shuts it.
            hideClose
            // Not while it shuts, when there's nothing left to ask about.
            closeRef={editing ? closeEditor : undefined}
          />
        )}
      </NowPlaying>
      <Panel
        title={t('kit.samples')}
        labelledBy={listTitleId}
        stickyHeader
        actions={
          <>
            <Button
              icon={fileImport.busy ? <DiscIcon turning muted /> : <Upload size={14} aria-hidden />}
              disabled={fileImport.busy}
              onClick={() => fileInput.current?.click()}
            >
              {fileImport.busy ? t('kit.addingFile') : t('kit.upload')}
            </Button>
            <input
              ref={fileInput}
              type="file"
              hidden
              accept={AUDIO_ACCEPT}
              onChange={(event) => {
                setUploaded(null)
                fileImport.add([...(event.target.files ?? [])])
                event.target.value = ''
              }}
            />
            <input
              type="search"
              aria-label={t('kit.search')}
              aria-describedby={used.length ? undefined : emptyId}
              placeholder={t('kit.search')}
              className={cn(inputClass, 'w-56 disabled:cursor-not-allowed disabled:opacity-50')}
              disabled={!used.length}
              value={query}
              onChange={(event) => setQuery(event.target.value)}
            />
          </>
        }
      >
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <Rocker
            label={t('kit.crates')}
            idBase={cratesId}
            value={crate}
            onChange={setCrate}
            items={CRATES.map((name) => ({
              id: name,
              label: (
                <>
                  {t(`kit.crate.${name}`)}
                  <span className="ml-1.5 inline-block font-mono font-normal tracking-normal opacity-70">
                    {crates[name].length}
                  </span>
                </>
              ),
            }))}
          />
          <div className="ml-auto flex flex-wrap items-center gap-4">
            {tagCrateOptions.length > 0 && (
              <select
                aria-label={t('tagCrates.label')}
                className={inputClass}
                value={tagCrate ? tagCrateValue : ''}
                onChange={(event) => setTagCrateValue(event.target.value)}
              >
                <option value="">{t('tagCrates.any')}</option>
                {crateOptions.tags.length > 0 && (
                  <optgroup label={t('tagCrates.tags')}>
                    {crateOptions.tags.map(({ tag, count }) => (
                      <option key={tag} value={crateValue({ kind: 'tag', tag })}>
                        {t('tagCrates.option', { name: tag, count })}
                      </option>
                    ))}
                  </optgroup>
                )}
                {crateOptions.roles.length > 0 && (
                  <optgroup label={t('tagCrates.roles')}>
                    {crateOptions.roles.map(({ role, count }) => (
                      <option key={role} value={crateValue({ kind: 'role', role })}>
                        {t('tagCrates.option', { name: t(`roles.${role}`), count })}
                      </option>
                    ))}
                  </optgroup>
                )}
              </select>
            )}
            <Switch
              label={t('patches.favouritesOnly')}
              checked={favouritesOnly}
              onChange={setFavouritesOnly}
            />
          </div>
        </div>
        <div
          role="tabpanel"
          id={`${cratesId}-${crate}-panel`}
          aria-labelledby={`${cratesId}-${crate}`}
          className="mt-3 flex min-w-0 flex-col gap-2"
        >
          {/* With nothing to count, the message below says it all. */}
          <div
            className={cn(
              'flex flex-wrap gap-x-2 text-sm text-muted-foreground',
              !used.length && 'sr-only',
            )}
          >
            <p role="status">
              {words.length > 0 || tagCrate || favouritesOnly
                ? t('kit.matches', { count: shown.length, total: crates[crate].length })
                : t('kit.count', { count: shown.length })}
            </p>
            {shown.length > 0 && <p>{t('kit.hint', { note: selectedNote })}</p>}
          </div>
          {shown.length === 0 ? (
            <p id={emptyId} className="py-6 text-sm text-muted-foreground">
              {emptyCrate}
            </p>
          ) : (
            <ul
              key={`${crate} ${tagCrate ? tagCrateValue : ''}`}
              // Two columns read down one and then the next, so the rows are counted out.
              style={{ '--rows': Math.ceil(shown.length / 2) } as CSSProperties}
              className="grid gap-1.5 motion-safe:animate-enter lg:grid-flow-col lg:grid-cols-2 lg:grid-rows-[repeat(var(--rows),auto)]"
            >
              {shown.map((row) => {
                const playing = audition.state.playing === `slot:${row.slot}`
                const onSelectedKey = row.kitKeys.includes(selected)
                const name = row.displayName ?? ''
                const keys = row.kitKeys.map(kitKeyName).join(' ')
                return (
                  <li
                    key={row.slot}
                    className={cn(
                      'relative flex min-w-0 items-center gap-2 rounded-sm border py-1 pr-2 pl-1 transition-colors has-[[data-tile]:focus-visible]:outline-2 has-[[data-tile]:focus-visible]:outline-offset-2 has-[[data-tile]:focus-visible]:outline-glow has-[[data-tile]:focus-visible]:outline-solid',
                      onSelectedKey
                        ? 'border-accent bg-accent/10'
                        : playing
                          ? 'border-border-strong bg-raised'
                          : 'border-border bg-surface hover:border-border-strong hover:bg-raised',
                    )}
                  >
                    <AuditionButton
                      className="z-10"
                      playing={playing}
                      label={t('kit.preview', { slot: row.slot, name })}
                      onPlay={() => store && void audition.actions.playSlot(store, row.record)}
                      onStop={audition.actions.stop}
                    />
                    <button
                      type="button"
                      data-tile
                      draggable
                      onDragStart={(event) => {
                        event.dataTransfer.setData(SLOT_MIME, String(row.slot))
                        event.dataTransfer.effectAllowed = 'link'
                        setDragging(true)
                      }}
                      onDragEnd={() => {
                        setDragging(false)
                        setDropTarget(null)
                      }}
                      onClick={() => assign(selected, row.slot)}
                      aria-label={t('kit.assignTo', {
                        slot: row.slot,
                        name,
                        note: kitKeyName(selected),
                      })}
                      className="flex min-w-0 flex-1 cursor-grab items-baseline gap-2 text-left outline-none after:absolute after:inset-0 after:content-[''] active:cursor-grabbing"
                    >
                      <span className="w-7 shrink-0 font-mono text-xs text-muted-foreground">
                        {row.slot}
                      </span>
                      <span className="truncate text-sm font-medium text-heading" title={name}>
                        {withoutWav(name)}
                      </span>
                    </button>
                    <TileWave set={set} row={row} />
                    <p className="w-9 shrink-0 truncate text-right font-mono text-[11px] text-glow">
                      <span className="sr-only">
                        {keys ? t('kit.onKeys', { keys }) : t('kit.offKeys')}
                      </span>
                      <span aria-hidden title={keys || undefined}>
                        {keys}
                      </span>
                    </p>
                    <Button
                      variant="quiet"
                      className="relative z-10 px-1.5"
                      aria-pressed={row.favourite}
                      aria-label={t('patches.favourite', { name })}
                      icon={
                        <Star
                          size={16}
                          aria-hidden
                          className={
                            row.favourite ? 'fill-glow text-glow' : 'text-muted-foreground'
                          }
                        />
                      }
                      onClick={() => void slots.actions.toggleFavourite(row.slot)}
                    />
                  </li>
                )
              })}
            </ul>
          )}
        </div>
      </Panel>
      {tagging && (
        <TagsDialog
          key={tagging.sampleId}
          sampleId={tagging.sampleId}
          name={tagging.name}
          onClose={() => {
            setTagging(null)
            setSamples.reload()
            setTagged((count) => count + 1)
          }}
        />
      )}
    </div>
  )
}
