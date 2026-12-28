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

/** Each pad's colour when it's struck, and its light's on the grooves, from C4 up. */
export const PAD_COLOURS = [
  '--color-tone-card',
  '--color-octave-up-2',
  '--color-tone-kit',
  '--color-octave-up-2',
  '--color-tone-kit',
  '--color-octave-up-1',
  '--color-tone-samples',
  '--color-tone-samples',
  '--color-octave-down-1',
  '--color-octave-down-1',
  '--color-octave-down-2',
  '--color-tone-patches',
  '--color-dial-mod',
] as const

/** How strongly the light colours a groove at its brightest, from 0 to 1. */
export const SPREAD_LEVEL = 0.6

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

/** A part of the device on its way into place: how solid it is, from 0 to 1, and how high above it. */
export interface Piece {
  shown: number
  lift: number
}

export interface Assembly {
  body: Piece
  platters: readonly [Piece, Piece]
  /** What's flush with the case: its slits, wells, buttons and screen. */
  fittings: Piece
  /** The 13 pads from C4, then the Fn key. */
  pads: readonly Piece[]
  /** How far each platter has still to turn as it slows, in radians. */
  spin: number
  /** How far out over the floor the grooves have spread, in the model's units. */
  reach: number
  /** How much of its swing the wave on the screen has, from 0 to 1. */
  wave: number
}

/** How long the device takes to come together. */
export const ASSEMBLY_MS = 2300

/**
 * The device `ms` into coming together: the case rises, the platters drop onto it spinning, the
 * pads land one by one from C4, and the screen's wave wakes last. From `ASSEMBLY_MS` on, all of it
 * is in place.
 */
export function assemblyAt(ms: number): Assembly {
  const through = (start: number, length: number) => clamp((ms - start) / length, 0, 1)
  const settle = (x: number) => 1 - (1 - x) ** 3
  // Goes a little past its place, then back to it, as a pad does when it lands.
  const land = (x: number) => 1 + 2.2 * (x - 1) ** 3 + 1.2 * (x - 1) ** 2
  const piece = (start: number, length: number, from: number, ease = settle): Piece => {
    const x = through(start, length)
    return { shown: Math.min(1, x * 2.5), lift: x === 1 ? 0 : (1 - ease(x)) * from }
  }
  return {
    body: piece(0, 600, -320),
    platters: [piece(380, 620, 420), piece(550, 620, 420)],
    fittings: piece(520, 400, 0),
    pads: [...stagePads, stageFn].map((_, index) => piece(850 + index * 65, 460, 380, land)),
    spin: (1 - settle(through(300, 1900))) * 7,
    reach: settle(through(100, 2100)) * 3600,
    wave: through(1800, 500),
  }
}
