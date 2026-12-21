/** A track's badge and settings, as the MD-7's sequencer screen writes them. */
import { useTranslation } from 'react-i18next'

import type { SeqTrack, Song } from '@/lib/sequencer/song'
import { cn } from '@/lib/utils'

const TRACK_COLOUR = [
  '[--track:var(--color-seq-1)]',
  '[--track:var(--color-seq-2)]',
  '[--track:var(--color-seq-3)]',
  '[--track:var(--color-seq-4)]',
]

/** Sets `--track` to the track's colour; a muted one drains to grey, as on the device. */
export const trackColour = (song: Song, track: number) =>
  song.tracks[track].muted ? '[--track:var(--color-seq-muted)]' : TRACK_COLOUR[track]

/** N, S or D: what the track plays, as on the device. */
function trackLetter({ type, kit }: SeqTrack) {
  if (type === 'notes') return 'N'
  const sounds = kit.filter((sound) => sound.kind !== 'none')
  return sounds.length > 0 && sounds.every((sound) => sound.kind === 'drum') ? 'D' : 'S'
}

export function TrackInfo({
  track,
  index,
  open = false,
}: {
  track: SeqTrack
  index: number
  open?: boolean
}) {
  const { t } = useTranslation()
  const sounds = track.kit.filter((sound) => sound.kind !== 'none').length

  return (
    <>
      <span
        aria-hidden
        className={cn(
          'flex h-8 w-10 shrink-0 items-center justify-center rounded-sm border-2 bg-(--track)/20 text-sm text-seq-ink',
          open ? 'border-seq-ink' : 'border-(--track)/60',
        )}
      >
        {trackLetter(track)}
        {index + 1}
      </span>
      <span
        className={cn(
          'hidden whitespace-nowrap text-(--track) md:flex',
          open ? 'flex-col gap-1' : 'flex-1 items-baseline gap-3',
        )}
      >
        <span className="text-base">
          {track.type === 'notes'
            ? `#${String(track.patch).padStart(3, '0')}`
            : t('sequencer.keysUsed', { count: sounds })}
        </span>
        {track.type === 'notes' && (
          <span className="text-xs">
            {t('sequencer.short.octave', {
              octave: `${track.octave < 0 ? '−' : '+'}${Math.abs(track.octave)}`,
            })}
          </span>
        )}
        <span className={cn('text-xs', !open && 'ml-auto')}>
          {track.muted
            ? t('sequencer.short.muted')
            : t('sequencer.barCount', { count: track.bars })}
        </span>
      </span>
    </>
  )
}
