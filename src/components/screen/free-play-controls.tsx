/**
 * The MD-7's Free Play page, live, with controls over the things drawn on it: the six dials, the
 * volume, the sound and the octave. A control is there only once its value has been read and while
 * its place can be found on the page.
 */
import { memo, useRef, type PointerEvent } from 'react'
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
import { tKey } from '@/components/messages'
import { cn } from '@/lib/utils'
import {
  DialSpot,
  LiveControls,
  Spot,
  pressClass,
  sliderClass,
  useValueText,
  type LivePicture,
  type SetParam,
} from './live-controls'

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

const BANKS: PatchBank[] = ['juno106', 'dx7', 'piano', 'amyboard']

/** Big enough to press on a small picture. */
const PRESSABLE = 'min-h-6 min-w-6'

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
      className={cn('cursor-pointer touch-none', PRESSABLE)}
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
        className={sliderClass}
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
      className={pressClass}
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
  monitor,
  slots,
  ...picture
}: {
  monitor: MonitorState
  /** The open set's user sounds, for their names. */
  slots: readonly SlotRecord[]
} & LivePicture) {
  const { t } = useTranslation()
  const link = useParams(PAGES, monitor)
  const { values, set } = link
  const boxes = findGuideBoxes(picture.tree, GUIDE_NOTES['free-play'])
  const volume = volumeOn(picture.tree)
  const dials = [...DIALS, ...(volume ? [['volume', volume] as const] : [])]
  const patch = values.get('patch')
  const octave = values.get('octave')
  const soundBox = boxes.get('sound')
  const octaveBox = boxes.get('octave')

  return (
    <LiveControls
      picture={picture}
      link={link}
      params={PARAMS}
      hint={t('screen.live.controls.free-play')}
    >
      {soundBox && patch !== undefined && (
        <Spot box={soundBox} className={PRESSABLE}>
          <SoundSelect value={patch} slots={slots} set={set} />
        </Spot>
      )}
      {dials.map(([note, def]) => {
        const box = boxes.get(note)
        const value = values.get(def.id)
        return (
          box &&
          value !== undefined && (
            <DialSpot
              key={def.id}
              def={def}
              value={value}
              box={box}
              className={PRESSABLE}
              set={set}
            />
          )
        )
      })}
      {octaveBox && octave !== undefined && <OctaveSpot value={octave} box={octaveBox} set={set} />}
    </LiveControls>
  )
}
