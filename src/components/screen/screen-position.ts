import type { GuideBox } from '@/lib/screen/guide'
import { SCREEN_HEIGHT, SCREEN_WIDTH } from '@/lib/screen/tree'

const percent = (part: number, whole: number) => `${(part / whole) * 100}%`

/** Where a box on the MD-7's screen goes in the overlay of a `ScreenView`, at any size. */
export const screenPosition = (box: GuideBox) => ({
  left: percent(box.x, SCREEN_WIDTH),
  top: percent(box.y, SCREEN_HEIGHT),
  width: percent(box.width, SCREEN_WIDTH),
  height: percent(box.height, SCREEN_HEIGHT),
})
