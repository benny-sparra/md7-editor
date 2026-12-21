/**
 * The Sequencer screen (docs/plan/sequencer.md), set out like the MD-7's: its four
 * tracks across a wide screen, with the chosen one open to put notes on. The firmware has no way to
 * send or receive a song yet, so this edits one that lives only on the screen, and the header doesn't link
 * here.
 */
import { useId, useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'

import { setTrack, toggleEvent } from '@/lib/sequencer/edit'
import {
  LAST_PATCH,
  MAX_BARS,
  MAX_BPM,
  MIN_BPM,
  TIME_SIGNATURES,
  emptySong,
  loopSteps,
  type SeqTrack,
} from '@/lib/sequencer/song'
import { cn } from '@/lib/utils'
import { FirmwareNote } from '@/components/gated/firmware-note'
import { Panel, inputClass, labelClass } from '@/components/ui/controls'
import { LampButton } from '@/components/ui/lamp-button'
import type { NotePosition } from './note-grid'
import { TrackScreen } from './track-screen'

/** A whole number: takes effect as soon as it's in range, and goes back to the last one if not. */
function NumberField({
  label,
  value,
  min,
  max,
  onChange,
}: {
  label: string
  value: number
  min: number
  max: number
  onChange: (value: number) => void
}) {
  const [draft, setDraft] = useState<string | null>(null)
  return (
    <label className={labelClass}>
      {label}
      <input
        type="number"
        min={min}
        max={max}
        value={draft ?? value}
        onChange={(event) => {
          setDraft(event.target.value)
          const next = event.target.valueAsNumber
          if (Number.isInteger(next) && next >= min && next <= max) onChange(next)
        }}
        onBlur={() => setDraft(null)}
        className={cn(inputClass, 'w-18')}
      />
    </label>
  )
}

function Settings({ title, children }: { title: string; children: ReactNode }) {
  const id = useId()
  return (
    <div role="group" aria-labelledby={id} className="flex flex-col gap-1.5">
      <h3 id={id} className="font-display text-sm font-semibold text-heading uppercase">
        {title}
      </h3>
      <div className="flex flex-wrap items-end gap-3">{children}</div>
    </div>
  )
}

export function SequencerScreen() {
  const { t } = useTranslation()
  const id = useId()
  const [song, setSong] = useState(emptySong)
  const [cursor, setCursor] = useState<NotePosition>({ step: 0, key: 0 })
  const track = song.selectedTrack
  const current = song.tracks[track]
  // A shorter loop or track, or another time signature, can leave the step past the end.
  const at = { ...cursor, step: Math.min(cursor.step, loopSteps(song, track) - 1) }

  const change = (settings: Partial<SeqTrack>) =>
    setSong((latest) => setTrack(latest, track, settings))

  return (
    <div className="flex flex-col gap-4">
      <Panel title={t('sequencer.title')} labelledBy={id}>
        <div className="flex flex-col gap-4">
          <TrackScreen
            song={song}
            at={at}
            onMove={setCursor}
            onOpen={(selectedTrack) => setSong((latest) => ({ ...latest, selectedTrack }))}
            onToggle={(note) =>
              setSong((latest) => toggleEvent(latest, track, note.step, note.key))
            }
          />
          <div className="flex flex-wrap gap-x-10 gap-y-4">
            <Settings title={t('sequencer.trackNumber', { track: track + 1 })}>
              <NumberField
                // Each track has its own values, so a half-typed one stays with its track.
                key={`sound-${track}`}
                label={t('sequencer.sound')}
                value={current.patch}
                min={0}
                max={LAST_PATCH}
                onChange={(patch) => change({ patch })}
              />
              <NumberField
                key={`octave-${track}`}
                label={t('sequencer.octave')}
                value={current.octave}
                min={-2}
                max={2}
                onChange={(octave) => change({ octave })}
              />
              <NumberField
                key={`bars-${track}`}
                label={t('sequencer.bars')}
                value={current.bars}
                min={1}
                max={MAX_BARS}
                onChange={(bars) => change({ bars })}
              />
              <LampButton
                className="h-8"
                label={t('sequencer.mute')}
                on={current.muted}
                onToggle={(on) => change({ muted: on === true })}
              />
            </Settings>
            <Settings title={t('sequencer.song')}>
              <NumberField
                label={t('sequencer.bpm')}
                value={song.bpm}
                min={MIN_BPM}
                max={MAX_BPM}
                onChange={(bpm) => setSong((latest) => ({ ...latest, bpm }))}
              />
              <label className={labelClass}>
                {t('sequencer.timeSignature')}
                <select
                  className={inputClass}
                  value={song.timeSignature}
                  onChange={(event) => {
                    const timeSignature = Number(event.target.value)
                    setSong((latest) => ({ ...latest, timeSignature }))
                  }}
                >
                  {TIME_SIGNATURES.map(({ beats, unit }, index) => (
                    <option key={index} value={index}>
                      {`${beats}/${unit}`}
                    </option>
                  ))}
                </select>
              </label>
              <label className={labelClass}>
                {t('sequencer.timing')}
                <select
                  className={inputClass}
                  value={song.freeTiming ? 'free' : 'quantised'}
                  onChange={(event) => {
                    const freeTiming = event.target.value === 'free'
                    setSong((latest) => ({ ...latest, freeTiming }))
                  }}
                >
                  <option value="quantised">{t('sequencer.quantised')}</option>
                  <option value="free">{t('sequencer.free')}</option>
                </select>
              </label>
            </Settings>
          </div>
        </div>
      </Panel>
      <FirmwareNote>{t('sequencer.gated')}</FirmwareNote>
    </div>
  )
}
