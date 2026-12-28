/*
  The MD-7 on Home's welcome: the wireframe's device seen closer, with pads that can be struck.
  Geometry, camera and hit testing only, no DOM; `md7-stage.tsx` paints it.
*/
import {
  body,
  bodyThickness,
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

const CAMERA_DISTANCE = 3600
const RESTING: WireframeView = { pitch: 0.86, yaw: -0.24 }
const SWAY_YAW = 0.07
const SWAY_RATE = 0.156
/** How far a drag can turn and tilt it: past this the keys would hide each other. */
const MAX_YAW = 0.85
const MIN_PITCH = 0.65
const MAX_PITCH = 1.1
const TURN_PER_PIXEL = 0.006
const TILT_PER_PIXEL = 0.004
/** The case's middle on screen at rest, from the point it turns about, in the model's units. */
const MIDDLE = { x: 55, y: 120 }
/** The least room between the case and the drawing's edge, in CSS pixels. */
const MARGIN = 4

export const NO_DRAG: WireframeView = { pitch: 0, yaw: 0 }

const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value))

/** The view after `seconds` of the slow sway, plus what a drag has added, kept within its range. */
function viewAt(seconds: number, drag: WireframeView): WireframeView {
  const sway = SWAY_YAW * Math.sin(seconds * SWAY_RATE)
  return {
    pitch: clamp(RESTING.pitch + drag.pitch, MIN_PITCH, MAX_PITCH),
    yaw: clamp(RESTING.yaw + sway + drag.yaw, -MAX_YAW, MAX_YAW),
  }
}

/**
 * `drag` after the pointer moves by `dx`, `dy` CSS pixels. The side that was grabbed follows the
 * pointer, so the far side turns the other way from the near one. It stops at the edge of the range
 * rather than winding up past it.
 */
export function dragBy(
  seconds: number,
  drag: WireframeView,
  dx: number,
  dy: number,
  grabbedFarSide: boolean,
): WireframeView {
  const base = viewAt(seconds, NO_DRAG)
  const view = viewAt(seconds, {
    pitch: drag.pitch + dy * TILT_PER_PIXEL * (grabbedFarSide ? -1 : 1),
    yaw: drag.yaw + dx * TURN_PER_PIXEL * (grabbedFarSide ? 1 : -1),
  })
  return { pitch: view.pitch - base.pitch, yaw: view.yaw - base.yaw }
}

/** The device after `seconds` of its slow sway and a drag, in a drawing `width` by `height`. */
export function stageAt(
  seconds: number,
  width: number,
  height: number,
  drag: WireframeView = NO_DRAG,
): Stage {
  const view = viewAt(seconds, drag)
  // The case is about 2,000 units across at rest and 1,200 deep on screen. Turned further it's
  // deeper, so the camera backs off to keep all of it in the drawing.
  let scale = Math.min(width / 2250, height / 1450)
  const unit: Stage = { view, camera: { distance: CAMERA_DISTANCE, scale: 1, x: 0, y: 0 } }
  for (const level of [lowerKey.top, -bodyThickness]) {
    for (const [x, y] of place(unit, stageBody, level)) {
      scale = Math.min(
        scale,
        Math.max(0, width / 2 - MARGIN) / Math.abs(x - MIDDLE.x),
        Math.max(0, height / 2 - MARGIN) / Math.abs(y - MIDDLE.y),
      )
    }
  }
  return {
    view,
    camera: {
      distance: CAMERA_DISTANCE,
      scale,
      x: width / 2 - MIDDLE.x * scale,
      y: height / 2 - MIDDLE.y * scale,
    },
  }
}

/** Points on the plan, at a height above the case's top, as they land in the drawing. */
export function place(stage: Stage, points: readonly Vec2[], y: number): Vec2[] {
  return points.map(([x, z]) => project(rotate([x, y - lift, z], stage.view), stage.camera))
}

/**
 * The canvas transform that lays a drawing flat on a pad's top, with its origin at the middle and
 * one unit to the model's. `press` is how far the pad is pushed in.
 */
export function onPad(
  stage: Stage,
  { outline, top }: StagePad,
  press: number,
): [a: number, b: number, c: number, d: number, e: number, f: number] {
  const middle = (values: number[]) => (Math.min(...values) + Math.max(...values)) / 2
  const x = middle(outline.map((point) => point[0]))
  const z = middle(outline.map((point) => point[1]))
  // A pad is small enough that the perspective across it doesn't show: a slope each way will do.
  const step = 10
  const [origin, across, down] = place(
    stage,
    [
      [x, z],
      [x + step, z],
      [x, z - step],
    ],
    top - press,
  )
  return [
    (across[0] - origin[0]) / step,
    (across[1] - origin[1]) / step,
    (down[0] - origin[0]) / step,
    (down[1] - origin[1]) / step,
    ...origin,
  ]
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
