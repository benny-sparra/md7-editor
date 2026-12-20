/**
 * The keys under the chosen patch's wave on the Synth screen, as tall as the pads are on Pads. The
 * screen beside them says what they play and where, and the octave buttons stand where the MD-7 has
 * its Fn key. The computer keys play them from anywhere on the screen.
 */
import { ChevronDown, ChevronUp } from 'lucide-react'
import { useId } from 'react'
import { useTranslation } from 'react-i18next'

import type { PatchOutput } from '@/hooks/use-patch-output'
import { cn } from '@/lib/utils'
import { keyOctaveEdgeClass, Md7Device } from '@/components/device/md7-device'
import { noteName } from '@/components/messages'
import {
  KeysStatus,
  OctaveButton,
  OutputSwitch,
  PatchKey,
  usePlayableKeys,
  type KeySound,
} from './patch-keys'

export function SynthKeys({
  name,
  sound,
  output,
}: {
  /** The patch the keys play. */
  name: string
  sound: KeySound
  output: PatchOutput
}) {
  const { t } = useTranslation()
  const keys = usePlayableKeys(sound)
  const offId = useId()
  return (
    // Below `sm` the keys would be too narrow to play, and the switch to fit: the bed keeps its width and scrolls.
    <div data-synth-keys className="overflow-x-auto">
      {keys.off && (
        <span id={offId} hidden>
          {sound.silent}
        </span>
      )}
      <Md7Device
        className="min-w-[42rem]"
        navigable
        controls={false}
        bare
        label={t('patches.keyboard.keys')}
        screen={
          <>
            <span role="status">{keys.range}</span>
            <span className="truncate text-glow/70">{name}</span>
            {output.connected && (
              <div className="mt-2">
                <OutputSwitch output={output} />
              </div>
            )}
          </>
        }
        fnKey={
          <div
            role="group"
            aria-label={t('patches.keyboard.octave')}
            className="flex w-full min-w-0 flex-col gap-1.5"
          >
            <OctaveButton keys={keys} by={1} icon={ChevronUp} className="w-full flex-1" />
            <OctaveButton keys={keys} by={-1} icon={ChevronDown} className="w-full flex-1" />
          </div>
        }
        renderKey={(index, black) => (
          <PatchKey
            keys={keys}
            index={index}
            black={black}
            describedBy={offId}
            className={cn(
              'h-28 flex-col justify-between p-1.5 leading-tight',
              // As on Pads, the keys only take the octave's colour once they're shifted.
              keys.octave !== 0 && keyOctaveEdgeClass(keys.octave),
            )}
          >
            {({ note, held, letter }) => (
              <>
                <span aria-hidden className="flex items-center justify-between opacity-70">
                  {noteName(note)}
                  {/* A dot as well as the colour: a lit key in the middle octave is white. */}
                  {held && <span className="size-2 rounded-full bg-current" />}
                </span>
                <kbd aria-hidden className="self-end font-mono opacity-70">
                  {letter}
                </kbd>
              </>
            )}
          </PatchKey>
        )}
      />
      <KeysStatus keys={keys} />
    </div>
  )
}
