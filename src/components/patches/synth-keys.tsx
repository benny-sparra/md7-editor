/**
 * The keys under the chosen patch's wave on the Synth screen, as tall as the pads are on Pads. The
 * screen beside them says what they play and where, and the octave buttons stand where the MD-7 has
 * its Fn key. The computer keys play them from anywhere on the screen. `compact` makes them short,
 * to fit under a patch's settings.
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
  compact = false,
}: {
  /** The patch the keys play. */
  name: string
  sound: KeySound
  output: PatchOutput
  compact?: boolean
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
        compact={compact}
        label={t('patches.keyboard.keys')}
        screen={
          <div
            className={cn(
              'flex min-w-0',
              compact
                ? 'relative items-center justify-between gap-2 max-sm:-mx-1'
                : 'flex-col justify-center',
            )}
          >
            {/* On a phone the switch needs the room, and the keys show their notes. */}
            <span role="status" className={cn(compact && output.connected && 'max-sm:sr-only')}>
              {keys.range}
            </span>
            {!compact && <span className="truncate text-glow/80">{name}</span>}
            {output.connected && (
              <div className={cn(!compact && 'mt-2')}>
                <OutputSwitch output={output} />
              </div>
            )}
          </div>
        }
        fnKey={
          <div
            role="group"
            aria-label={t('patches.keyboard.octave')}
            className={cn('flex w-full min-w-0 gap-1.5', !compact && 'flex-col')}
          >
            {([1, -1] as const).map((by) => (
              <OctaveButton
                key={by}
                keys={keys}
                by={by}
                icon={by > 0 ? ChevronUp : ChevronDown}
                size={compact ? 'stretch' : 'sm'}
                className={cn('flex-1', !compact && 'w-full')}
              />
            ))}
          </div>
        }
        renderKey={(index, black) => (
          <PatchKey
            keys={keys}
            index={index}
            black={black}
            flat={compact}
            describedBy={offId}
            className={cn(
              'flex-col justify-between',
              compact ? 'h-12 p-1 leading-none' : 'h-28 p-1.5 leading-tight',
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
