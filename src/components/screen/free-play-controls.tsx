/**
 * The MD-7's Free Play page, live, with controls over the things drawn on it: the six dials, the
 * volume, the sound and the octave. They are invisible native inputs laid over the picture, which
 * the MD-7 itself redraws as its values change (`useParams`). A control is there only once its
 * value has been read and while its place can be found on the page.
 */
import { memo, useId, useRef, type ComponentProps, type PointerEvent, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'

import type { MonitorState } from '@/hooks/use-monitor'
import { useParams } from '@/hooks/use-params'
import { displayName } from '@/hooks/use-slots'
import type { SlotRecord } from '@/lib/card/types'
import { PAGE_SOUND, PAGE_VOLUMES, SETTINGS_PARAMS, SOUND_PARAMS } from '@/lib/params/definitions'
import type { ParamDef } from '@/lib/params/types'
import { FACTORY_PATCHES, type PatchBank } from '@/lib/patches/factory'
import { PATCH_BANK_LABEL_KEYS } from '@/lib/patches/search'
import { GUIDE_NOTES, findGuideBoxes, type GuideBox } from '@/lib/screen/guide'
import type { ScreenTree } from '@/lib/screen/tree'
import { errorMessage, paramProblem, paramValue, tKey } from '@/components/messages'
import { useDragValue } from '@/components/ui/use-drag-value'
import { cn } from '@/lib/utils'
import { screenPosition } from './screen-position'
import { ScreenView } from './screen-view'

const PAGES = [PAGE_SOUND, PAGE_VOLUMES]
const PARAMS = [...SOUND_PARAMS, ...SETTINGS_PARAMS]
const paramOf = (id: string) => PARAMS.find((def) => def.id === id)!

/** The page's dials: the guide's note that finds each, and the parameter it shows. */
const DIALS = [
  ['bend', paramOf('bend')],
  ['mod', paramOf('mod')],
  ['filter', paramOf('filterCutoff')],
  ['resonance', paramOf('filterResonance')],
  ['envelope', paramOf('filterEnv')],
  ['tracking', paramOf('keyTracking')],
] as const
const OCTAVE = paramOf('octave')
const PATCH = paramOf('patch')

/** The one volume the page shows is for wherever the sound is going. */
const VOLUMES: Record<string, ParamDef> = {
  'SPK VOL': paramOf('speakerVolume'),
  'HP VOL': paramOf('headphoneVolume'),
  'USB VOL': paramOf('usbVolume'),
}
const volumeOn = (tree: ScreenTree) =>
  tree.nodes.map((node) => VOLUMES[node.text.trim()]).find(Boolean)

/** Pixels of vertical drag for a dial's whole range, as the editor's own knobs. */
const DRAG_PIXELS = 160

const BANKS: PatchBank[] = ['juno106', 'dx7', 'piano', 'amyboard']

type SetParam = (def: ParamDef, value: number) => void

/** A control's place on the picture, outlined while it is pointed at or has focus. */
function Spot({
  box,
  className,
  children,
  ...handlers
}: { box: GuideBox; children: ReactNode } & ComponentProps<'div'>) {
  return (
    <div
      {...handlers}
      style={screenPosition(box)}
      className={cn(
        'absolute min-h-6 min-w-6 rounded-xs hover:bg-accent/15 hover:outline-1 hover:outline-accent has-focus-visible:outline-2 has-focus-visible:outline-glow',
        className,
      )}
    >
      {children}
    </div>
  )
}

const inputClass = 'pointer-events-none absolute inset-0 size-full appearance-none opacity-0'

function useValueText(def: ParamDef, value: number) {
  const { t, i18n } = useTranslation()
  return paramValue(t, def.format(value), i18n.language)
}

/** A dial: dragged up or down, or turned from the keyboard. */
function DialSpot({
  def,
  value,
  box,
  set,
}: {
  def: ParamDef
  value: number
  box: GuideBox
  set: SetParam
}) {
  const { t } = useTranslation()
  const hintId = useId()
  // Bend springs back, as the disc does, so the MD-7 is never left out of tune.
  const springs = def.id === 'bend'
  const bent = useRef(false)
  const { input, commit, handlers } = useDragValue({
    value,
    min: def.min,
    max: def.max,
    pixels: DRAG_PIXELS,
    onValueChange: (next) => {
      bent.current = springs
      set(def, next)
    },
  })
  const spring = () => {
    if (!bent.current) return
    bent.current = false
    set(def, 0)
  }
  return (
    <Spot
      box={box}
      className="cursor-ns-resize touch-none"
      {...handlers}
      onPointerUp={() => {
        handlers.onPointerUp()
        spring()
      }}
      onPointerCancel={() => {
        handlers.onPointerCancel()
        spring()
      }}
    >
      <input
        ref={input}
        type="range"
        min={def.min}
        max={def.max}
        value={value}
        aria-label={tKey(t, def.labelKey)}
        aria-valuetext={useValueText(def, value)}
        aria-describedby={springs ? hintId : undefined}
        onChange={(event) => commit(Number(event.target.value))}
        onBlur={spring}
        className={inputClass}
      />
      {springs && (
        <span id={hintId} className="sr-only">
          {t('screen.live.bendSprings')}
        </span>
      )}
    </Spot>
  )
}

/** The octave meter: press or slide to one of its steps, or use the keyboard. */
function OctaveSpot({ value, box, set }: { value: number; box: GuideBox; set: SetParam }) {
  const { t } = useTranslation()
  const input = useRef<HTMLInputElement>(null)
  const { min, max } = OCTAVE
  const slideTo = (event: PointerEvent<HTMLDivElement>) => {
    const { left, width } = event.currentTarget.getBoundingClientRect()
    if (width === 0) return
    const step = min + Math.floor(((event.clientX - left) / width) * (max - min + 1))
    const next = Math.min(max, Math.max(min, step))
    if (next !== value) set(OCTAVE, next)
  }
  return (
    <Spot
      box={box}
      className="cursor-pointer touch-none"
      onPointerDown={(event) => {
        if (event.button !== 0) return
        event.preventDefault()
        input.current?.focus()
        event.currentTarget.setPointerCapture?.(event.pointerId)
        slideTo(event)
      }}
      onPointerMove={(event) => {
        if (event.buttons & 1) slideTo(event)
      }}
    >
      <input
        ref={input}
        type="range"
        min={min}
        max={max}
        value={value}
        aria-label={tKey(t, OCTAVE.labelKey)}
        aria-valuetext={useValueText(OCTAVE, value)}
        onChange={(event) => set(OCTAVE, Number(event.target.value))}
        className={inputClass}
      />
    </Spot>
  )
}

/** Every sound the MD-7 has. Memoised: the picture redraws many times a second, this needn't. */
const SoundSelect = memo(function SoundSelect({
  value,
  slots,
  set,
}: {
  value: number
  slots: readonly SlotRecord[]
  set: SetParam
}) {
  const { t } = useTranslation()
  const named = value < FACTORY_PATCHES.length || slots.some(({ slot }) => slot === value)
  return (
    <select
      aria-label={t('screen.guide.notes.free-play.sound.title')}
      value={value}
      onChange={(event) => set(PATCH, Number(event.target.value))}
      className="absolute inset-0 size-full cursor-pointer opacity-0"
    >
      {/* A slot the open set knows nothing of. */}
      {!named && <option value={value}>#{value}</option>}
      {BANKS.map((bank) => (
        <optgroup key={bank} label={tKey(t, PATCH_BANK_LABEL_KEYS[bank])}>
          {FACTORY_PATCHES.filter((patch) => patch.bank === bank).map(({ index, name }) => (
            <option key={index} value={index}>
              {name}
            </option>
          ))}
        </optgroup>
      ))}
      {slots.length > 0 && (
        <optgroup label={t('patches.bank.user')}>
          {slots.map(({ slot, file }) => (
            <option key={slot} value={slot}>
              {displayName(file)}
            </option>
          ))}
        </optgroup>
      )}
    </select>
  )
})

export function FreePlayScreen({
  tree,
  monitor,
  slots,
  ...picture
}: {
  tree: ScreenTree
  monitor: MonitorState
  /** The open set's user sounds, for their names. */
  slots: readonly SlotRecord[]
} & Omit<ComponentProps<typeof ScreenView>, 'tree' | 'overlay'>) {
  const { t, i18n } = useTranslation()
  const { status, error, values, problem, set } = useParams(PAGES, monitor)
  const ready = status === 'ready'
  const boxes = findGuideBoxes(tree, GUIDE_NOTES['free-play'])
  const volume = volumeOn(tree)
  const dials = [...DIALS, ...(volume ? [['volume', volume] as const] : [])]
  const patch = values.get('patch')
  const octave = values.get('octave')
  const soundBox = boxes.get('sound')
  const octaveBox = boxes.get('octave')
  const message =
    status === 'failed'
      ? errorMessage(t, error ?? 'unknown')
      : problem && paramProblem(t, problem, PARAMS, i18n.language)

  return (
    <>
      <ScreenView
        {...picture}
        tree={tree}
        overlay={
          ready && (
            <div className="absolute inset-0">
              {soundBox && patch !== undefined && (
                <Spot box={soundBox}>
                  <SoundSelect value={patch} slots={slots} set={set} />
                </Spot>
              )}
              {dials.map(([note, def]) => {
                const box = boxes.get(note)
                const value = values.get(def.id)
                return (
                  box &&
                  value !== undefined && (
                    <DialSpot key={def.id} def={def} value={value} box={box} set={set} />
                  )
                )
              })}
              {octaveBox && octave !== undefined && (
                <OctaveSpot value={octave} box={octaveBox} set={set} />
              )}
            </div>
          )
        }
      />
      {/* Room for a message is kept, so one arriving moves nothing. */}
      <div className="mt-2 min-h-15 text-sm text-muted-foreground sm:min-h-10">
        <p role="status" className="text-foreground empty:hidden">
          {message}
        </p>
        {ready && !message && <p>{t('screen.live.controls')}</p>}
      </div>
    </>
  )
}
