/*
  The header's MD-7: the device as key lines in perspective, traced from its top-down photo
  (2000 × 1216 px), with the two platters turning. Geometry and camera only, no DOM, so tests can
  check it; `md7-wireframe.tsx` paints what this returns.

  Model space: x to the right, y up, z away from the viewer, in the photo's pixels, centred on the
  case.
*/

export type Vec2 = readonly [number, number]
type Vec3 = readonly [number, number, number]
/** x, y, width, height, corner radius, in photo pixels. */
export type Rect = readonly [number, number, number, number, number]

export type WireframeView = {
  /** Tilt of the camera above the panel, in radians. */
  pitch: number
  /** Turn about the vertical axis, in radians. */
  yaw: number
}

/** A line on the canvas. `dim` is hidden-side detail; `hot` is a platter's mark. */
export type WireLine = readonly [
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  dim: boolean,
  hot: boolean,
]

const centre = { x: 1015, y: 596 }
export const bodyThickness = 70
export const body: Rect = [95, 42, 1840, 1108, 44]
export const platters = [
  { x: 575, y: 395, r: 322 },
  { x: 1456, y: 393, r: 323 },
] as const
const platterTop = 6
export const wells: Rect[] = [
  [218, 735, 404, 195, 16],
  [815, 730, 1100, 200, 16],
]
export const upperKeys = [323, 520, 916, 1115, 1313]
export const upperKey = { y: 752, w: 172, h: 166, top: 26, base: -3 }
export const screen: Rect = [1462, 760, 415, 137, 8]
export const lowerKey = {
  first: 227,
  pitch: 197.5,
  count: 9,
  y: 942,
  w: 186,
  h: 184,
  top: 34,
  base: 0,
}
export const buttons = [912, 1017, 1121].map((x) => ({ x, y: 665, r: 27 }))
export const slits: Rect[] = [
  [165, 318, 14, 154, 7],
  [1851, 316, 14, 154, 7],
]

/** How fast each platter turns, in radians a second: slow, and not in step with each other. */
export const platterSpeeds = [0.32, -0.19] as const

/** Where the camera rests, and how far it sways either side of that. */
const restingView: WireframeView = { pitch: 0.95, yaw: 0 }
const swayYaw = 0.32
const swayPeriodSeconds = 24
/** How far a drag can turn and tilt it: the camera is fitted to this range, so it never clips. */
const maxYaw = 0.6
const minPitch = 0.7
const maxPitch = 1.15

const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value))

/**
 * The view at a moment: a slow sway either side of the resting view, plus what a drag has added,
 * kept within the range the camera is fitted to.
 */
export function viewAt(seconds: number, drag: WireframeView = { pitch: 0, yaw: 0 }): WireframeView {
  const sway = swayYaw * Math.sin((seconds / swayPeriodSeconds) * Math.PI * 2)
  return {
    pitch: clamp(restingView.pitch + drag.pitch, minPitch, maxPitch),
    yaw: clamp(restingView.yaw + sway + drag.yaw, -maxYaw, maxYaw),
  }
}

type Loop = {
  base: number
  /** The case: its far walls are left out rather than shown dimly. */
  isCase: boolean
  points: readonly Vec2[]
  posts: readonly number[]
  top: number
}

export function toModel(px: number, py: number): Vec2 {
  return [px - centre.x, centre.y - py]
}

export function roundedRect([x, y, w, h, r]: Rect, segments: number): Vec2[] {
  const radius = Math.min(r, w / 2, h / 2)
  const corners: Vec3[] = [
    [x + w - radius, y + radius, -90],
    [x + w - radius, y + h - radius, 0],
    [x + radius, y + h - radius, 90],
    [x + radius, y + radius, 180],
  ]
  const points: Vec2[] = []
  for (const [cx, cy, start] of corners) {
    for (let step = 0; step <= segments; step += 1) {
      const angle = ((start + (step / segments) * 90) * Math.PI) / 180
      points.push(toModel(cx + Math.cos(angle) * radius, cy + Math.sin(angle) * radius))
    }
  }
  return points
}

export function circle(x: number, y: number, r: number, count: number): Vec2[] {
  return Array.from({ length: count }, (_, index) => {
    const angle = (index / count) * Math.PI * 2
    return toModel(x + Math.cos(angle) * r, y + Math.sin(angle) * r)
  })
}

const cornerPosts = (segments: number) =>
  [0, 1, 2, 3].map((corner) => Math.round(segments / 2) + corner * (segments + 1))

function rectLoop(rect: Rect, top: number, base = top, segments = 3): Loop {
  return {
    base,
    isCase: false,
    points: roundedRect(rect, segments),
    posts: base === top ? [] : cornerPosts(segments),
    top,
  }
}

function buildLoops(): Loop[] {
  const loops: Loop[] = [
    {
      base: -bodyThickness,
      isCase: true,
      points: roundedRect(body, 6),
      posts: [3, 10, 17, 24],
      top: 0,
    },
  ]
  for (const slit of slits) loops.push(rectLoop(slit, 0, 0, 2))
  for (const well of wells) loops.push(rectLoop(well, -3))
  for (const { x, y, r } of platters) {
    loops.push({ base: 0, isCase: false, points: circle(x, y, r, 48), posts: [], top: platterTop })
    loops.push({
      base: platterTop,
      isCase: false,
      points: circle(x, y, r * 0.26, 20),
      posts: [],
      top: platterTop,
    })
  }
  for (const { x, y, r } of buttons) {
    loops.push({ base: 0, isCase: false, points: circle(x, y, r, 12), posts: [0, 6], top: 8 })
  }
  for (const x of upperKeys) {
    const { y, w, h, top, base } = upperKey
    loops.push(rectLoop([x - w / 2, y, w, h, 18], top, base))
  }
  loops.push(rectLoop(screen, upperKey.base, upperKey.base, 2))
  for (let index = 0; index < lowerKey.count; index += 1) {
    const { first, pitch, y, w, h, top, base } = lowerKey
    loops.push(rectLoop([first + index * pitch - w / 2, y, w, h, 22], top, base))
  }
  return loops
}

let cachedLoops: Loop[] | undefined
const loops = () => (cachedLoops ??= buildLoops())

/** The case turns about its middle, not its top. */
export const lift = bodyThickness / 2

export function rotate([x, y, z]: Vec3, { pitch, yaw }: WireframeView): Vec3 {
  const cosYaw = Math.cos(yaw)
  const sinYaw = Math.sin(yaw)
  const turnedX = x * cosYaw + z * sinYaw
  const turnedZ = -x * sinYaw + z * cosYaw
  const cosPitch = Math.cos(pitch)
  const sinPitch = Math.sin(pitch)
  return [turnedX, y * cosPitch + turnedZ * sinPitch, -y * sinPitch + turnedZ * cosPitch]
}

export type Camera = { distance: number; scale: number; x: number; y: number }

const cameraDistance = 4200
const unitCamera: Camera = { distance: cameraDistance, scale: 1, x: 0, y: 0 }

export function project([x, y, z]: Vec3, camera: Camera): Vec2 {
  const shrink = camera.distance / (camera.distance + z)
  return [camera.x + x * camera.scale * shrink, camera.y - y * camera.scale * shrink]
}

let fitted: { camera: Camera; height: number; width: number } | undefined

/**
 * A camera that keeps the whole case in the box however it is turned: the case's bounds are
 * measured at the ends of the turn and tilt ranges, then scaled and centred to fit.
 */
function makeCamera(width: number, height: number): Camera {
  if (fitted?.width === width && fitted.height === height) return fitted.camera
  let [minX, minY, maxX, maxY] = [Infinity, Infinity, -Infinity, -Infinity]
  for (const view of [-maxYaw, 0, maxYaw].flatMap((yaw) =>
    [minPitch, restingView.pitch, maxPitch].map((pitch) => ({ pitch, yaw })),
  )) {
    for (const [x, z] of roundedRect(body, 2)) {
      for (const y of [0, -bodyThickness, lowerKey.top]) {
        const [px, py] = project(rotate([x, y - lift, z], view), unitCamera)
        minX = Math.min(minX, px)
        maxX = Math.max(maxX, px)
        minY = Math.min(minY, py)
        maxY = Math.max(maxY, py)
      }
    }
  }
  const margin = 2
  const scale = Math.min(
    (width - margin * 2) / (maxX - minX),
    (height - margin * 2) / (maxY - minY),
  )
  const camera = {
    distance: cameraDistance,
    scale,
    x: width / 2 - (scale * (minX + maxX)) / 2,
    y: height / 2 - (scale * (minY + maxY)) / 2,
  }
  fitted = { camera, height, width }
  return camera
}

function signedArea(points: readonly Vec2[]) {
  let area = 0
  points.forEach(([x1, z1], index) => {
    const [x2, z2] = points[(index + 1) % points.length]
    area += x1 * z2 - x2 * z1
  })
  return area / 2
}

/** Whether a wall between two points faces the camera, so far walls can be left out or dimmed. */
function wallFacesCamera(
  a: Vec2,
  b: Vec2,
  counterClockwise: boolean,
  view: WireframeView,
  camera: Camera,
  level: number,
) {
  const dx = b[0] - a[0]
  const dz = b[1] - a[1]
  const normal: Vec3 = counterClockwise ? [dz, 0, -dx] : [-dz, 0, dx]
  const middle = rotate([(a[0] + b[0]) / 2, level, (a[1] + b[1]) / 2], view)
  const turned = rotate(normal, view)
  const toCamera: Vec3 = [-middle[0], -middle[1], -camera.distance - middle[2]]
  return turned[0] * toCamera[0] + turned[1] * toCamera[1] + turned[2] * toCamera[2] > 0
}

/**
 * The lines of the device for one view, at the given size, with each platter's mark at its angle
 * (radians, clockwise from twelve o'clock as seen from above).
 */
export function frameLines(
  view: WireframeView,
  width: number,
  height: number,
  platterAngles: readonly number[],
): WireLine[] {
  const camera = makeCamera(width, height)
  const lines: WireLine[] = []
  const at = (x: number, y: number, z: number) => project(rotate([x, y - lift, z], view), camera)
  const push = (a: Vec2, b: Vec2, dim: boolean, hot = false) =>
    lines.push([a[0], a[1], b[0], b[1], dim, hot])

  for (const loop of loops()) {
    const { points } = loop
    const top = points.map(([x, z]) => at(x, loop.top, z))
    top.forEach((point, index) => push(point, top[(index + 1) % top.length], false))
    if (loop.base === loop.top) continue

    const counterClockwise = signedArea(points) > 0
    const facing = points.map((point, index) =>
      wallFacesCamera(
        point,
        points[(index + 1) % points.length],
        counterClockwise,
        view,
        camera,
        loop.top - lift,
      ),
    )
    const base = points.map(([x, z]) => at(x, loop.base, z))
    facing.forEach((visible, index) => {
      const next = (index + 1) % points.length
      const before = facing[(index + points.length - 1) % points.length]
      const silhouette = visible !== before
      const post = loop.posts.includes(index)
      if (loop.isCase) {
        if (visible) push(base[index], base[next], false)
        if (silhouette || (post && (visible || before))) push(top[index], base[index], false)
        return
      }
      push(base[index], base[next], !visible)
      if (silhouette || post) push(top[index], base[index], !silhouette && !(visible || before))
    })
  }

  // Each platter's mark: the slit near its rim, turning with it.
  platters.forEach(({ x, y, r }, index) => {
    const angle = platterAngles[index] ?? 0
    const dx = Math.sin(angle)
    const dy = -Math.cos(angle)
    const [x1, z1] = toModel(x + dx * r * 0.76, y + dy * r * 0.76)
    const [x2, z2] = toModel(x + dx * r * 0.9, y + dy * r * 0.9)
    push(at(x1, platterTop, z1), at(x2, platterTop, z2), false, true)
  })
  return lines
}
