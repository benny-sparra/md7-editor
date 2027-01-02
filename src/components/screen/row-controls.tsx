/**
 * The MD-7's MIDI / USB and Settings pages, live, with a control over each row the firmware shares:
 * a switch, a list, or a value to drag. Rows without a parameter (disc zero, diagnostics, firmware
 * and MIDI clock) are only pictured, and a row scrolled out of sight has no control. What would take the MD-7 away from the editor is asked first.
 */
import { useEffect, useId, useState } from 'react'
import { useTranslation } from 'react-i18next'

import type { MonitorState } from '@/hooks/use-monitor'
import { useParams } from '@/hooks/use-params'
import { PAGE_MIDI, PAGE_SETTINGS, SETTINGS_PARAMS, isToggle } from '@/lib/params/definitions'
import type { ParamDef } from '@/lib/params/types'
import { SETTINGS_ROWS, findGuideBoxes, type GuideBox, type GuideNote } from '@/lib/screen/guide'
import { tKey } from '@/components/messages'
import { ConfirmDialog } from '@/components/ui/confirm-dialog'
import { DialSpot, LiveControls, Spot, pressClass, type LivePicture } from './live-controls'

type RowPage = 'midi' | 'settings'

/** The changes that restart the MD-7 without this editor. */
export type Leaving = 'usbAudio' | 'usbMidi'

/** A MIDI row, found by its name. */
const midiRow = (id: string, name: string): GuideNote => ({
  id,
  anchor: { label: new RegExp(`^${name}$`) },
})

/** Each row by the parameter it shows. */
const ROWS: Record<RowPage, GuideNote[]> = {
  midi: [
    midiRow('bluetoothMidi', 'Bluetooth'),
    midiRow('usbMidi', 'USB'),
    midiRow('midiChannel', 'MIDI Channel'),
    midiRow('m0Control', 'M0 Control'),
    midiRow('m0Feature', 'M0 Feature'),
    midiRow('m1Control', 'M1 Control'),
    midiRow('m1Feature', 'M1 Feature'),
  ],
  settings: [
    { id: 'usbAudio', anchor: SETTINGS_ROWS.usbAudio },
    { id: 'dualOut', anchor: SETTINGS_ROWS.dualOut },
    { id: 'ledBrightness', anchor: SETTINGS_ROWS.led },
  ],
}
const PAGES: Record<RowPage, readonly number[]> = { midi: [PAGE_MIDI], settings: [PAGE_SETTINGS] }

/** The MIDI rows are found by their names alone, so they are widened to take in the value. */
const MIDI_ROW_WIDTH = 200

function SwitchSpot({
  def,
  value,
  box,
  locked,
  onChange,
}: {
  def: ParamDef
  value: number
  box: GuideBox
  /** Why it can't be switched just now. It keeps its focus, so the reason can be heard. */
  locked: string | undefined
  onChange: (value: number) => void
}) {
  const { t } = useTranslation()
  const lockedId = useId()
  return (
    <Spot box={box}>
      <input
        type="checkbox"
        role="switch"
        checked={value === 1}
        aria-checked={value === 1}
        aria-label={tKey(t, def.labelKey)}
        aria-disabled={locked !== undefined || undefined}
        aria-describedby={locked ? lockedId : undefined}
        onChange={(event) => onChange(event.target.checked ? 1 : 0)}
        className={pressClass}
      />
      {locked && (
        <span id={lockedId} className="sr-only">
          {locked}
        </span>
      )}
    </Spot>
  )
}

function ListSpot({
  def,
  value,
  box,
  onChange,
}: {
  def: ParamDef
  value: number
  box: GuideBox
  onChange: (value: number) => void
}) {
  const { t } = useTranslation()
  return (
    <Spot box={box}>
      <select
        aria-label={tKey(t, def.labelKey)}
        value={value}
        onChange={(event) => onChange(Number(event.target.value))}
        className={pressClass}
      >
        {Array.from({ length: def.max - def.min + 1 }, (_, index) => (
          <option key={index} value={def.min + index}>
            {def.options ? tKey(t, def.options[index]) : def.min + index}
          </option>
        ))}
      </select>
    </Spot>
  )
}

export function RowScreen({
  page,
  monitor,
  onLeaving,
  ...picture
}: {
  page: RowPage
  monitor: MonitorState
  /** The MD-7 is about to leave this computer, or won't after all. */
  onLeaving: (why: Leaving | null) => void
} & LivePicture) {
  const { t } = useTranslation()
  const link = useParams(PAGES[page], monitor)
  const { values, problem, set } = link
  const [asking, setAsking] = useState<Leaving | null>(null)
  const [explaining, setExplaining] = useState(false)
  // Bluetooth MIDI can't go on while USB MIDI is, and the editor only reaches the MD-7 by USB.
  const lockedReason =
    values.get('usbMidi') === 1 && values.get('bluetoothMidi') === 0
      ? t('live.bluetoothLocked')
      : undefined

  useEffect(() => {
    if (problem) onLeaving(null)
  }, [problem, onLeaving])

  const boxes = findGuideBoxes(picture.tree, ROWS[page])
  const rows = ROWS[page].flatMap(({ id }) => {
    const def = SETTINGS_PARAMS.find((each) => each.id === id)!
    const value = values.get(id)
    const box = boxes.get(id)
    if (!box || value === undefined) return []
    return [{ def, value, box: page === 'midi' ? { ...box, width: MIDI_ROW_WIDTH } : box }]
  })

  const change = (def: ParamDef, value: number) => {
    const locked = def.id === 'bluetoothMidi' && lockedReason !== undefined
    setExplaining(locked)
    if (locked) return
    if (def.id === 'usbAudio' && value === 1) setAsking('usbAudio')
    else if (def.id === 'usbMidi' && value === 0) setAsking('usbMidi')
    else set(def, value)
  }
  const question = asking ?? 'usbMidi'

  return (
    <>
      <LiveControls
        picture={picture}
        link={link}
        params={SETTINGS_PARAMS}
        hint={rows.length > 0 ? t(`screen.live.controls.${page}`) : null}
        note={explaining ? lockedReason : null}
      >
        {rows.map(({ def, value, box }) => {
          const props = { def, value, box }
          if (isToggle(def)) {
            return (
              <SwitchSpot
                key={def.id}
                {...props}
                locked={def.id === 'bluetoothMidi' ? lockedReason : undefined}
                onChange={(next) => change(def, next)}
              />
            )
          }
          if (def.id === 'ledBrightness') return <DialSpot key={def.id} {...props} set={change} />
          return <ListSpot key={def.id} {...props} onChange={(next) => change(def, next)} />
        })}
      </LiveControls>
      <ConfirmDialog
        open={asking !== null}
        title={t(`live.${question}.title`)}
        confirmLabel={t(`live.${question}.confirm`)}
        closeLabel={t(`live.${question}.close`)}
        onCancel={() => setAsking(null)}
        onConfirm={() => {
          setAsking(null)
          onLeaving(question)
          set(
            SETTINGS_PARAMS.find((def) => def.id === question)!,
            question === 'usbAudio' ? 1 : 0,
          )
        }}
      >
        <p>{t(`live.${question}.body`)}</p>
      </ConfirmDialog>
    </>
  )
}
