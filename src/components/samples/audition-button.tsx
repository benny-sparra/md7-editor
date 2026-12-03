/** The round machined play button that auditions a slot, sample or file; it spins while playing. */
import { Play } from 'lucide-react'
import { useTranslation } from 'react-i18next'

import { PlatterSpin } from '@/components/ui/disc'
import { cn } from '@/lib/utils'

interface AuditionButtonProps {
  playing: boolean
  /** The accessible name while stopped, such as “Play slot 258”. */
  label: string
  onPlay: () => void
  onStop: () => void
  disabled?: boolean
  /** The id of the text saying why it's disabled. */
  describedBy?: string
  className?: string
}

export function AuditionButton({
  playing,
  label,
  onPlay,
  onStop,
  disabled,
  describedBy,
  className,
}: AuditionButtonProps) {
  const { t } = useTranslation()
  return (
    <button
      type="button"
      aria-label={playing ? t('audition.stop') : label}
      aria-pressed={playing}
      aria-describedby={describedBy}
      disabled={disabled}
      onClick={playing ? onStop : onPlay}
      className={cn(
        'relative flex size-7 shrink-0 items-center justify-center rounded-full',
        playing ? 'machined-accent text-on-accent' : 'machined text-glow',
        disabled && 'cursor-not-allowed opacity-50',
        className,
      )}
    >
      {playing ? (
        <PlatterSpin />
      ) : (
        <Play size={12} aria-hidden fill="currentColor" className="ml-0.5" />
      )}
    </button>
  )
}
