/** Turning the mirror's RGB565 screen into canvas pixels. */
import type { Area } from './mirror'
import { rgb565ToRgb } from './tile'
import { SCREEN_WIDTH } from './tree'

/** The smallest area holding both. */
export function unionArea(a: Area | null, b: Area): Area {
  if (!a) return b
  const x = Math.min(a.x, b.x)
  const y = Math.min(a.y, b.y)
  return {
    x,
    y,
    width: Math.max(a.x + a.width, b.x + b.width) - x,
    height: Math.max(a.y + a.height, b.y + b.height) - y,
  }
}

/** Copies `area` of a whole-screen RGB565 buffer into a whole-screen RGBA one. */
export function paintRgb565(pixels: Uint16Array, rgba: Uint8ClampedArray, area: Area): void {
  for (let row = area.y; row < area.y + area.height; row++) {
    for (let col = area.x; col < area.x + area.width; col++) {
      const i = row * SCREEN_WIDTH + col
      const [r, g, b] = rgb565ToRgb(pixels[i])
      rgba[4 * i] = r
      rgba[4 * i + 1] = g
      rgba[4 * i + 2] = b
      rgba[4 * i + 3] = 255
    }
  }
}
