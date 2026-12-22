/**
 * The header's button for the "MD-7 Screen" window: a small picture of the screen over its name.
 * The picture is a step grid after the MD-7's Drum Looper, drawn for this size, as the device's own
 * pages are too fine to shrink; pointing at the button or focusing it runs the playhead across. It
 * is decoration: the name is the caption. A phone has room only for an icon.
 */
import { Maximize2, Monitor } from 'lucide-react'
import { useTranslation } from 'react-i18next'

const STEPS = 16
const STEP_WIDTH = 10.4
const ROW_HEIGHT = 8.7
const LEFT = 4.3
const TOP = 3.5

/** Each row's colour, from the Drum Looper's voices, and the steps with a hit. */
const ROWS: [string, number[]][] = [
  ['#00ffcc', [1, 5, 9, 13]],
  ['#ff4466', [5, 13]],
  ['#ffd93d', [1, 3, 5, 7, 9, 11, 13, 15]],
  ['#ffaa00', [4, 12]],
  ['#c77dff', [11, 14]],
  ['#ff6b35', [8, 16]],
]

function StepGrid() {
  return (
    <svg aria-hidden viewBox="0 0 174 58" className="block w-full max-sm:hidden">
      {ROWS.map(([colour, hits], row) =>
        Array.from({ length: STEPS }, (_, step) => {
          const hit = hits.includes(step + 1)
          return (
            <rect
              key={`${row}-${step}`}
              x={LEFT + step * STEP_WIDTH}
              y={TOP + row * ROW_HEIGHT}
              width={9.2}
              height={7.4}
              rx={2}
              fill={hit ? colour : '#14161d'}
              stroke={hit ? colour : '#334455'}
              strokeWidth={0.6}
            />
          )
        }),
      )}
      <rect
        x={LEFT - 0.6}
        y={2}
        width={STEP_WIDTH}
        height={54}
        rx={2}
        className="fill-white/20 motion-safe:group-hover:animate-playhead motion-safe:group-focus-visible:animate-playhead"
      />
    </svg>
  )
}

export function ScreenTile({ open, onToggle }: { open: boolean; onToggle: () => void }) {
  const { t } = useTranslation()
  return (
    <button
      type="button"
      aria-pressed={open}
      title={t('screen.guide.title')}
      onClick={onToggle}
      // Stretches to the Set column beside it, and has a fixed width, so nothing in the header shifts.
      className="group flex shrink-0 flex-col justify-center overflow-hidden rounded-sm border border-field-edge bg-well text-sm font-medium text-chrome-ink transition-colors hover:border-glow aria-pressed:border-accent max-sm:px-3 sm:w-44"
    >
      <StepGrid />
      <Monitor size={16} aria-hidden className="sm:hidden" />
      <span className="flex min-h-0 flex-1 items-center justify-between border-t border-field-edge bg-raised px-2.5 text-xs transition-colors group-hover:bg-raised-hover max-sm:sr-only">
        {t('screen.guide.title')}
        <Maximize2 size={12} aria-hidden className="text-chrome-ink-muted" />
      </span>
    </button>
  )
}
