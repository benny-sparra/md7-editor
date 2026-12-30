/**
 * The MD-7's Drum Looper page, live: a button over each step of each voice, the tempo and
 * play/pause. Under the picture, as the page itself has no room for them, are the sound, volume, pan
 * and pitch of the voice chosen by its name, and the whole loop's swing. The step the MD-7 is on
 * follows its disc, so it is only pictured.
 */
import { memo, useId, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'

import type { MonitorState } from '@/hooks/use-monitor'
import { useParams } from '@/hooks/use-params'
import { displayName } from '@/hooks/use-slots'
import type { SlotRecord } from '@/lib/card/types'
import {
  LOOPER,
  LOOPER_DRUMS,
  LOOPER_PARAMS,
  LOOPER_STEPS,
  PAGE_LOOPER,
  type LooperVoice,
} from '@/lib/params/definitions'
import type { ParamDef } from '@/lib/params/types'
import { GUIDE_NOTES, findGuideBoxes } from '@/lib/screen/guide'
import { findLooperRows, type LooperRow } from '@/lib/screen/looper'
import { tKey } from '@/components/messages'
import { inputClass } from '@/components/ui/controls'
import { InfoTip } from '@/components/ui/info-tip'
import { Knob } from '@/components/ui/knob'
import { cn } from '@/lib/utils'
import {
  DialSpot,
  LiveControls,
  Spot,
  pressClass,
  useValueText,
  type LivePicture,
  type SetParam,
} from './live-controls'
import { screenPosition } from './screen-position'

const PAGES = [PAGE_LOOPER]
const PAN_CENTRE = 64
type Values = ReturnType<typeof useParams>['values']

/**
 * Every step of every voice: one tab stop, with the arrows moving across steps and voices. Memoised,
 * as the picture redraws on every beat and this needn't.
 */
const StepGrid = memo(function StepGrid({
  rows,
  values,
  set,
}: {
  rows: readonly LooperRow[]
  values: Values
  set: SetParam
}) {
  const { t } = useTranslation()
  const hintId = useId()
  const [stop, setStop] = useState(0)
  const buttons = useRef<(HTMLButtonElement | null)[]>([])

  const move = (event: KeyboardEvent) => {
    const voice = Math.floor(stop / LOOPER_STEPS)
    const step = stop % LOOPER_STEPS
    const to = {
      ArrowLeft: [voice, step - 1],
      ArrowRight: [voice, step + 1],
      ArrowUp: [voice - 1, step],
      ArrowDown: [voice + 1, step],
      Home: [voice, 0],
      End: [voice, LOOPER_STEPS - 1],
    }[event.key]
    if (!to) return
    event.preventDefault()
    const clamp = (value: number, count: number) => Math.min(count - 1, Math.max(0, value))
    const next = clamp(to[0], rows.length) * LOOPER_STEPS + clamp(to[1], LOOPER_STEPS)
    buttons.current[next]?.focus()
  }

  return (
    <div
      role="group"
      aria-label={t('screen.guide.notes.drum-looper.pattern.title')}
      aria-describedby={hintId}
    >
      <span id={hintId} className="sr-only">
        {t('screen.live.looper.keys')}
      </span>
      {rows.map(({ name, steps }, voice) =>
        steps.map((box, step) => {
          const def = LOOPER.steps[step]
          const hits = values.get(def.id) ?? 0
          const index = voice * LOOPER_STEPS + step
          return (
            <button
              key={index}
              ref={(element) => {
                buttons.current[index] = element
              }}
              type="button"
              tabIndex={index === stop ? 0 : -1}
              aria-pressed={((hits >> voice) & 1) === 1}
              aria-label={t('screen.live.looper.step', {
                number: voice + 1,
                name,
                step: step + 1,
              })}
              onFocus={() => setStop(index)}
              onKeyDown={move}
              onClick={() => set(def, hits ^ (1 << voice))}
              style={screenPosition(box)}
              className="absolute cursor-pointer rounded-xs hover:bg-accent/15 hover:outline-1 hover:outline-accent focus-visible:z-10 focus-visible:outline-2 focus-visible:outline-glow"
            />
          )
        }),
      )}
    </div>
  )
})

/** What a voice plays: a built-in drum, or one of the open set's samples. */
function VoiceSound({
  def,
  value,
  slots,
  set,
}: {
  def: ParamDef
  value: number
  slots: readonly SlotRecord[]
  set: SetParam
}) {
  const { t } = useTranslation()
  const id = useId()
  const named = value < LOOPER_DRUMS.length || slots.some(({ slot }) => slot === value)
  return (
    <div className="flex min-w-40 flex-1 flex-col gap-2 text-sm">
      <label htmlFor={id} className="text-heading">
        {tKey(t, def.labelKey)}
      </label>
      <select
        id={id}
        value={value}
        onChange={(event) => set(def, Number(event.target.value))}
        className={inputClass}
      >
        {/* A slot the open set knows nothing of. */}
        {!named && <option value={value}>#{value}</option>}
        <optgroup label={t('screen.live.looper.builtIn')}>
          {LOOPER_DRUMS.map((name, drum) => (
            <option key={name} value={drum}>
              {name}
            </option>
          ))}
        </optgroup>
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
    </div>
  )
}

function LabelledKnob({
  def,
  value,
  middle = 0,
  tip,
  set,
}: {
  def: ParamDef
  value: number
  /** The value the knob lights from, either side. */
  middle?: number
  /** A note on what it does, beside its name. */
  tip?: ReactNode
  set: SetParam
}) {
  const { t } = useTranslation()
  const id = useId()
  const text = useValueText(def, value)
  return (
    <div className="flex w-20 flex-col items-center gap-1 text-center text-sm">
      <div className="flex items-center">
        <label htmlFor={id} className="text-heading">
          {tKey(t, def.labelKey)}
        </label>
        {tip}
      </div>
      <Knob
        id={id}
        size={48}
        min={def.min - middle}
        max={def.max - middle}
        value={value - middle}
        aria-valuetext={text}
        onValueChange={(next) => set(def, next + middle)}
      />
      <output htmlFor={id} className="font-mono text-chrome-ink">
        {text}
      </output>
    </div>
  )
}

/** The chosen voice's sound and mix, laid out in the row it is given so the swing can follow on. */
function VoiceSettings({
  name,
  colour,
  voice: { sound, volume, pan, pitch },
  values,
  slots,
  set,
}: {
  name: string
  /** The drum's colour in the picture, `rrggbb`. */
  colour: string
  voice: LooperVoice
  values: Values
  slots: readonly SlotRecord[]
  set: SetParam
}) {
  const headingId = useId()
  const plays = values.get(sound.id)
  return (
    <div role="group" aria-labelledby={headingId} className="contents">
      {/* Raised where it is too dark to read here, as LoTom's violet is; the hue stays. */}
      <h3
        id={headingId}
        style={{ color: `oklch(from #${colour} max(l, 0.65) c h)` }}
        className="w-full text-sm font-medium text-heading"
      >
        {name}
      </h3>
      {plays !== undefined && <VoiceSound def={sound} value={plays} slots={slots} set={set} />}
      {[volume, pan, pitch].map((def) => {
        const value = values.get(def.id)
        return (
          value !== undefined && (
            <LabelledKnob
              key={def.id}
              def={def}
              value={value}
              middle={def === pan ? PAN_CENTRE : 0}
              set={set}
            />
          )
        )
      })}
    </div>
  )
}

export function DrumLooperScreen({
  monitor,
  slots,
  ...picture
}: {
  monitor: MonitorState
  /** The open set's user sounds, for their names. */
  slots: readonly SlotRecord[]
} & LivePicture) {
  const { t } = useTranslation()
  const radios = useId()
  const link = useParams(PAGES, monitor)
  const { status, values, problem, set } = link
  const [chosen, setChosen] = useState(0)

  // The same rows from one redraw to the next, unless one has moved or been renamed.
  const found = JSON.stringify(findLooperRows(picture.tree))
  const rows = useMemo(() => JSON.parse(found) as LooperRow[] | null, [found])
  const boxes = findGuideBoxes(picture.tree, GUIDE_NOTES['drum-looper'])
  const tempo = values.get(LOOPER.tempo.id)
  const playing = values.get(LOOPER.playing.id)
  const swing = values.get(LOOPER.swing.id)
  const tempoBox = boxes.get('tempo')
  const stateBox = boxes.get('state')
  const nameOf = (voice: number) =>
    t('screen.live.looper.voice', { number: voice + 1, name: rows?.[voice].name })

  const soundKept = problem?.code === 'kept' && LOOPER.voices.some((v) => v.sound.id === problem.id)

  return (
    <>
      <LiveControls
        picture={picture}
        link={link}
        params={LOOPER_PARAMS}
        hint={values.size > 0 ? t('screen.live.controls.drum-looper') : null}
        note={soundKept ? t('screen.live.looper.soundKept') : null}
        room="min-h-10 sm:min-h-5"
      >
        {tempoBox && tempo !== undefined && (
          <DialSpot
            def={LOOPER.tempo}
            value={tempo}
            box={tempoBox}
            className="min-h-6 min-w-6"
            set={set}
          />
        )}
        {stateBox && playing !== undefined && (
          <Spot box={stateBox} className="min-h-6 min-w-6">
            <button
              type="button"
              aria-label={t(playing ? 'screen.live.looper.pause' : 'screen.live.looper.play')}
              onClick={() => set(LOOPER.playing, playing ? 0 : 1)}
              className={pressClass}
            />
          </Spot>
        )}
        {rows && values.size > 0 && (
          <>
            <div role="radiogroup" aria-label={t('screen.guide.notes.drum-looper.voices.title')}>
              {rows.map(({ voice: box }, voice) => (
                <Spot
                  key={voice}
                  box={box}
                  className={cn(voice === chosen && 'outline-1 outline-accent')}
                >
                  <input
                    type="radio"
                    name={radios}
                    checked={voice === chosen}
                    aria-label={nameOf(voice)}
                    onChange={() => setChosen(voice)}
                    className={pressClass}
                  />
                </Spot>
              ))}
            </div>
            <StepGrid rows={rows} values={values} set={set} />
          </>
        )}
      </LiveControls>
      {status === 'ready' && rows && values.size > 0 && (
        <div className="mt-2 flex flex-wrap items-start gap-x-4 gap-y-2">
          <VoiceSettings
            name={nameOf(chosen)}
            colour={rows[chosen].colour}
            voice={LOOPER.voices[chosen]}
            values={values}
            slots={slots}
            set={set}
          />
          {/* The whole loop's, so outside the voice's group. */}
          {swing !== undefined && (
            <LabelledKnob
              def={LOOPER.swing}
              value={swing}
              tip={
                <InfoTip label={t('screen.live.looper.swingAbout')} className="-my-0.5">
                  {t('screen.live.looper.swingHelp')}
                </InfoTip>
              }
              set={set}
            />
          )}
        </div>
      )}
    </>
  )
}
