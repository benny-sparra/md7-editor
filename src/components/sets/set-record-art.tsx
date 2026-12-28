import { useMemo } from 'react'

import { useRecordLevels } from '@/hooks/use-record-levels'
import {
  groovePath,
  LABEL_RADIUS,
  RECORD_GROOVES,
  RECORD_RADIUS,
  recordSamples,
} from '@/lib/sets/record-art'
import type { SetRecord } from '@/lib/sets/types'
import { cn } from '@/lib/utils'

/**
 * A Set's cover: a record with a groove for each sample, blank while it has none. The active Set's
 * label and every third groove take the accent. It turns while the pointer is over its item, a
 * `group/set`. Decoration only: the item says the same in text.
 */
export function SetRecordArt({
  set,
  active,
  className,
}: {
  set: Pick<SetRecord, 'info' | 'files'>
  active: boolean
  className?: string
}) {
  const { info, files } = set
  const samples = useMemo(() => recordSamples({ info, files }), [info, files])
  const levels = useRecordLevels(samples)
  const blank = samples.length === 0

  return (
    <svg
      aria-hidden
      data-set-record
      viewBox="-50 -50 100 100"
      fillRule="evenodd"
      className={cn(
        'shrink-0 rounded-full motion-safe:animate-record group-hover/set:motion-safe:[animation-play-state:running]',
        className,
      )}
    >
      <circle r={RECORD_RADIUS} className="fill-well stroke-field-edge" strokeWidth={0.7} />
      {blank
        ? Array.from({ length: RECORD_GROOVES }, (_, index) => (
            <path
              key={index}
              d={groovePath(null, index, RECORD_GROOVES)}
              className="fill-field-edge"
            />
          ))
        : samples.map((sampleId, index) => (
            <path
              key={index}
              data-groove
              d={groovePath(
                (sampleId !== null && levels.get(sampleId)) || null,
                index,
                samples.length,
              )}
              className={
                active
                  ? index % 3 === 0
                    ? 'fill-accent'
                    : 'fill-foreground/70'
                  : index % 3 === 0
                    ? 'fill-muted-foreground'
                    : 'fill-field-edge'
              }
            />
          ))}
      <circle
        r={LABEL_RADIUS}
        className={active ? 'fill-accent' : blank ? 'fill-raised-hover' : 'fill-field-edge'}
      />
      {/* The spindle hole and a mark on the label, which show it turning. */}
      <circle r={2.2} className="fill-well" />
      <rect x={-0.9} y={-12} width={1.8} height={5} className="fill-well" />
    </svg>
  )
}
