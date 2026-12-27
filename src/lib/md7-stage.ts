/*
  The MD-7 on Home's welcome: the wireframe's device seen closer, with pads that can be struck.
  Geometry, camera and hit testing only, no DOM; `md7-stage.tsx` paints it.
*/
import {
  body,
  lift,
  lowerKey,
  project,
  rotate,
  roundedRect,
  upperKey,
  upperKeys,
  type Camera,
  type Rect,
  type Vec2,
  type WireframeView,
} from './md7-wireframe'

export interface StagePad {
  outline: readonly Vec2[]
  base: number
  top: number
  black: boolean
}

export interface Stage {
  view: WireframeView
  camera: Camera
}

const BLACK_KEYS = [1, 3, 6, 8, 10]
const WHITE_KEYS = [0, 2, 4, 5, 7, 9, 11, 12]

const lowerRect = (index: number): Rect => [
  lowerKey.first + index * lowerKey.pitch - lowerKey.w / 2,
  lowerKey.y,
  lowerKey.w,
  lowerKey.h,
  22,
]

/** The 13 pads by kit key, 0 = C4. */
export const stagePads: readonly StagePad[] = Array.from({ length: 13 }, (_, key) => {
  const upper = BLACK_KEYS.indexOf(key)
  const black = upper >= 0
  const rect: Rect = black
    ? [upperKeys[upper] - upperKey.w / 2, upperKey.y, upperKey.w, upperKey.h, 18]
    : lowerRect(WHITE_KEYS.indexOf(key))
  const { base, top } = black ? upperKey : lowerKey
  return { outline: roundedRect(rect, 4), base, top, black }
})

/** The clear Fn key, after the last pad. */
export const stageFn: StagePad = {
  outline: roundedRect(lowerRect(WHITE_KEYS.length), 4),
  base: lowerKey.base,
  top: lowerKey.top,
  black: false,
}

/** Where the text is beside the device, in CSS pixels of the drawing's width. */
const WIDE = 700
const SWAY_YAW = 0.07
const SWAY_RATE = 0.156

/** The device after `seconds` of its slow sway, in a drawing `width` by `height`. */
export function stageAt(seconds: number, width: number, height: number): Stage {
  const wide = width >= WIDE
  // The case is about 2,300 units across at this turn, and three quarters as deep on screen.
  const scale = wide
    ? Math.min((width * 0.6) / 2350, height / 1450)
    : Math.min(width / 2250, height / 1450)
  return {
    view: { pitch: 0.86, yaw: -0.24 + SWAY_YAW * Math.sin(seconds * SWAY_RATE) },
    camera: { distance: 3600, scale, x: wide ? width * 0.68 : width / 2, y: height * 0.46 },
  }
}

/** Points on the plan, at a height above the case's top, as they land in the drawing. */
export function place(stage: Stage, points: readonly Vec2[], y: number): Vec2[] {
  return points.map(([x, z]) => project(rotate([x, y - lift, z], stage.view), stage.camera))
}

function contains(polygon: readonly Vec2[], x: number, y: number) {
  let inside = false
  polygon.forEach(([x1, y1], index) => {
    const [x2, y2] = polygon[(index + polygon.length - 1) % polygon.length]
    if (y1 > y !== y2 > y && x < ((x2 - x1) * (y - y1)) / (y2 - y1) + x1) inside = !inside
  })
  return inside
}

/** The pad under a point in the drawing, or null. The white pads stand in front of the black. */
export function padAt(stage: Stage, x: number, y: number): number | null {
  for (const key of [...WHITE_KEYS, ...BLACK_KEYS]) {
    const { outline, top } = stagePads[key]
    if (contains(place(stage, outline, top), x, y)) return key
  }
  return null
}

/** The case's outline at its top. */
export const stageBody = roundedRect(body, 6)
