/** The recording level meter's maths (docs/plan/recording.md §1): peaks in dBFS that fall slowly. */
import { peak } from '@/lib/wav/dsp'

/** The bottom of the meter, in dBFS. Silence reads as this. */
export const METER_FLOOR_DB = -60
/** How fast a reading falls once the sound has, in dB a second: slow enough to read. */
const FALL_DB_PER_SECOND = 30
/** A converter at its limit gives this or a hair more, never quite 1 in 16 bits. */
const CLIP_LEVEL = 0.999

/** A linear level as dBFS, no lower than the meter goes. */
const toDb = (level: number) =>
  level > 0 ? Math.max(METER_FLOOR_DB, 20 * Math.log10(level)) : METER_FLOOR_DB

/** The meter's readings after `chunk`, which lasts `seconds`, one per channel. */
export function meterLevels(
  previous: readonly number[],
  chunk: readonly Float32Array[],
  seconds: number,
): number[] {
  return chunk.map((channel, index) =>
    Math.max(
      Math.min(0, toDb(peak([channel]))),
      (previous[index] ?? METER_FLOOR_DB) - FALL_DB_PER_SECOND * seconds,
      METER_FLOOR_DB,
    ),
  )
}

/** Whether any sample in `chunk` is at full scale, which means the input is too loud. */
export const isClipped = (chunk: readonly Float32Array[]) => peak(chunk) >= CLIP_LEVEL
