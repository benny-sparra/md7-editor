import { useEffect, useImperativeHandle, useRef, type Ref, type RefObject } from 'react'

import {
  ASSEMBLY_MS,
  assemblyAt,
  dragBy,
  NO_DRAG,
  onPad,
  PAD_COLOURS,
  padAt,
  place,
  SPREAD_LEVEL,
  stageAt,
  stageBody,
  stageFn,
  stagePads,
  type Piece,
  type Stage,
  type StagePad,
} from '@/lib/md7-stage'
import {
  bodyThickness,
  buttons,
  circle,
  platters,
  roundedRect,
  screen,
  slits,
  toModel,
  wells,
  type Vec2,
} from '@/lib/md7-wireframe'

/** The longest step one frame takes, so a stalled frame doesn't jump the platters round. */
const LONGEST_STEP_MS = 50
/** The least time between frames while it only sways, which is too slow to need every one. */
const SWAY_FRAME_MS = 45
/** How fast each platter turns, in radians a second. */
const PLATTER_SPEEDS = [0.48, -0.3] as const
/** How far a pointer moves before it's a drag, so that playing a pad doesn't nudge the device. */
const DRAG_SLOP = 5
/** After a drag it holds where it was left for a moment, then eases back into its sway. */
const HOLD_AFTER_DRAG_MS = 1500
const EASE_BACK_PER_SECOND = 1.6
/** How long a struck pad stays lit, and how long its light takes to cross the grooves. */
const LIT_MS = 420
const SPREAD_MS = 3200
/** How far the light travels in a second, and the width of its front, in the model's units. */
const SPREAD_SPEED = 1500
const SPREAD_WIDTH = 230
/** The pads' letters fade in one after another, outwards from the first pad struck. */
const LETTERS_WAIT_MS = 180
const LETTERS_STEP_MS = 45
const LETTERS_FADE_MS = 350
/** How tall the letters are, in the model's units. */
const LETTER_SIZE = 74
/** The floor's grooves, centred on the point the device turns about, so the sway leaves them be. */
const FLOOR_RADII = Array.from({ length: 38 }, (_, index) => 500 + index * 74)
/**
 * Whether the device has come together since the page loaded. It does so once, not each time Home
 * opens, and again after a reload.
 */
let assembled = false

/** Light on a groove, from 0 to 1. */
interface Light {
  colour: string
  level: number
}

export interface Md7StageHandle {
  /**
   * Lights a pad and sends its light out across the grooves. The first strike with `showLetters`
   * brings up the pads' letters, which then stay.
   */
  strike: (key: number, showLetters: boolean) => void
}

interface Md7StageProps {
  ref?: Ref<Md7StageHandle>
  /**
   * The canvas for the floor's grooves, which can reach past the device's own drawing and behind
   * what's around it.
   */
  floorRef: RefObject<HTMLCanvasElement | null>
  /** Whether each pad has a sample; one without is drawn faintly and can't be struck. */
  playable: readonly boolean[]
  /** The computer key that plays each pad, drawn on it once the letters are up. */
  letters: readonly string[]
  /** The pad with keyboard focus, which its hidden button can't show. */
  focused: number | null
  /** Holds the sway and the platters still. Reduced motion does too. */
  paused: boolean
  onPress: (key: number, byTouch: boolean) => void
  onRelease: (key: number) => void
  className?: string
}

/**
 * Home's MD-7, drawn as key lines on a platter's grooves, swaying slowly. The first time it's shown
 * after the page loads it comes together piece by piece; playing it, dragging it, focusing a pad or
 * pausing puts it straight in place, as reduced motion does. A struck pad lights in its own colour,
 * which runs out over the grooves; with reduced motion only the pad lights.
 * The first strike not made by touch also brings up the computer key that plays each pad.
 * Dragging turns and tilts it, from a pad as well; paused or with reduced motion it stays as left.
 * Hidden from assistive technology: the pads' buttons are beside it, in `SetsHero`.
 */
export function Md7Stage({
  ref,
  floorRef,
  playable,
  letters,
  focused,
  paused,
  onPress,
  onRelease,
  className,
}: Md7StageProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const latest = useRef({ playable, letters, focused, paused, onPress, onRelease })
  const strikeRef = useRef<Md7StageHandle['strike']>(() => {})
  const refreshRef = useRef<() => void>(() => {})
  useImperativeHandle(ref, () => ({ strike: (...args) => strikeRef.current(...args) }), [])

  useEffect(() => {
    latest.current = { playable, letters, focused, paused, onPress, onRelease }
    refreshRef.current()
  })

  useEffect(() => {
    const canvas = canvasRef.current
    const context = canvas?.getContext('2d')
    const floor = floorRef.current
    const floorContext = floor?.getContext('2d')
    if (!canvas || !context || !floor || !floorContext) return

    const style = getComputedStyle(canvas)
    const token = (name: string) => style.getPropertyValue(name).trim() || '#f4f1ea'
    const palette = {
      ink: token('--color-heading'),
      letter: token('--color-muted-foreground'),
      faint: token('--color-field-edge'),
      groove: token('--color-chrome-groove'),
      mark: token('--color-accent'),
      focus: token('--color-glow'),
      surface: token('--color-surface'),
      well: token('--color-background'),
      pads: PAD_COLOURS.map(token),
    }
    const typeface = token('--font-display')
    const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)')
    // Start part-way round, so the marks aren't both at twelve o'clock.
    const angles = [0.6, 2.4]
    let elapsed = 0
    let last = 0
    let frame = 0
    let strikes: { key: number; at: number }[] = []
    let stage: Stage = stageAt(0, 1, 1)
    // The strike the letters spread from, once there's been one.
    let lettersFrom: { key: number; at: number } | null = null
    // Whether the floor was last painted with light on it, which the next painting clears.
    let floorLit = false
    // The tilt and size the floor was last painted at. Turning the device leaves its rings be.
    let floorView = ''
    // How long the device has been coming together. From ASSEMBLY_MS on it's in place.
    let built = assembled ? ASSEMBLY_MS : 0
    let assembly = assemblyAt(built)
    const finishAssembly = () => {
      assembled = true
      built = ASSEMBLY_MS
    }
    // What dragging has added to the sway, the pointer that's dragging, and when a drag last ended.
    let drag = NO_DRAG
    let grab: { id: number; x: number; y: number; far: boolean; turning: boolean } | null = null
    let draggedAt = 0

    const trace = (points: readonly Vec2[], close = true) => {
      context.beginPath()
      points.forEach(([x, y], index) => (index ? context.lineTo(x, y) : context.moveTo(x, y)))
      if (close) context.closePath()
    }
    const stroke = (points: readonly Vec2[], colour: string, width = 1.5, close = true) => {
      trace(points, close)
      context.strokeStyle = colour
      context.lineWidth = width
      context.stroke()
    }
    const fill = (points: readonly Vec2[], colour: string) => {
      trace(points)
      context.fillStyle = colour
      context.fill()
    }

    /** A solid with its near walls over its far ones: base, walls, then top. */
    const solid = (
      outline: readonly Vec2[],
      from: number,
      to: number,
      ink: string,
      width = 1.5,
    ) => {
      const base = place(stage, outline, from)
      const top = place(stage, outline, to)
      fill(base, palette.surface)
      stroke(base, ink, width)
      const next = (index: number) => (index + 1) % outline.length
      const near = top.map(([x, y], index) => {
        const [x2, y2] = top[next(index)]
        return (x2 - x) * (base[index][1] - y) - (y2 - y) * (base[index][0] - x) > 0
      })
      // The near walls as one shape, then their edges as one line: a platter has dozens.
      context.beginPath()
      near.forEach((visible, index) => {
        if (!visible) return
        context.moveTo(...top[index])
        context.lineTo(...top[next(index)])
        context.lineTo(...base[next(index)])
        context.lineTo(...base[index])
        context.closePath()
      })
      context.fillStyle = palette.surface
      context.fill()
      context.strokeStyle = palette.surface
      context.lineWidth = 1
      context.stroke()
      context.beginPath()
      near.forEach((visible, index) => {
        if (visible) {
          context.moveTo(...base[index])
          context.lineTo(...base[next(index)])
        }
        if (visible !== near[(index + near.length - 1) % near.length]) {
          context.moveTo(...top[index])
          context.lineTo(...base[index])
        }
      })
      context.strokeStyle = ink
      context.lineWidth = width
      context.stroke()
      fill(top, palette.surface)
      stroke(top, ink, width)
      return top
    }

    /** Paints a part of the device as solid as it has become, at its height above its place. */
    const piece = ({ shown, lift }: Piece, paint: (lift: number) => void) => {
      if (shown === 0) return
      context.globalAlpha = shown
      paint(lift)
      context.globalAlpha = 1
    }

    /** The light each pad struck lately casts at a distance from the middle, in its own colour. */
    const lightAt = (distance: number, now: number): Light[] => {
      if (reduced?.matches) return []
      return strikes.flatMap(({ key, at }) => {
        const age = now - at
        const front = (age / 1000) * SPREAD_SPEED
        const near = Math.exp(-(((distance - front) / SPREAD_WIDTH) ** 2))
        const level = near * Math.max(0, 1 - age / SPREAD_MS) * SPREAD_LEVEL
        return level < 0.02 ? [] : [{ colour: palette.pads[key], level }]
      })
    }
    /** Rings about a point: all of them in one stroke, then again for each light on each one. */
    const grooves = (
      on: CanvasRenderingContext2D,
      rings: readonly { outline: readonly Vec2[]; lights: readonly Light[] }[],
      height: number,
    ) => {
      const shown = on.globalAlpha
      const placed = rings.map(({ outline, lights }) => ({
        points: place(stage, outline, height),
        lights,
      }))
      const ring = (points: readonly Vec2[]) => {
        points.forEach(([x, y], index) => (index ? on.lineTo(x, y) : on.moveTo(x, y)))
        on.closePath()
      }
      on.beginPath()
      for (const { points } of placed) ring(points)
      on.strokeStyle = palette.groove
      on.lineWidth = 1.1
      on.stroke()
      for (const { points, lights } of placed) {
        if (lights.length === 0) continue
        on.beginPath()
        ring(points)
        for (const { colour, level } of lights) {
          on.strokeStyle = colour
          on.globalAlpha = level * shown
          on.lineWidth = 1.2 + level * 0.5
          on.stroke()
        }
      }
      on.globalAlpha = shown
    }

    /** Matches a canvas to its size on the page. True when it changed, which also clears it. */
    const fit = (target: HTMLCanvasElement, width: number, height: number, density: number) => {
      const pixelWidth = Math.round(width * density)
      const pixelHeight = Math.round(height * density)
      if (target.width === pixelWidth && target.height === pixelHeight) return false
      target.width = pixelWidth
      target.height = pixelHeight
      return true
    }

    /** The light at the front of the grooves as they spread, while the device comes together. */
    const frontAt = (radius: number): Light[] => {
      const near = Math.exp(-(((radius - assembly.reach) / SPREAD_WIDTH) ** 2))
      const level = near * Math.max(0, 1 - assembly.reach / FLOOR_RADII.at(-1)!) * SPREAD_LEVEL
      return level < 0.02 ? [] : [{ colour: palette.mark, level }]
    }

    /**
     * Paints the floor when its size, its tilt, its place under the device or the light on it
     * changes, not on every frame.
     */
    const drawFloor = (now: number, density: number) => {
      const width = floor.clientWidth
      const height = floor.clientHeight
      const resized = fit(floor, width, height, density)
      const [here, there] = [floor.getBoundingClientRect(), canvas.getBoundingClientRect()]
      // Rounded, so that scrolling's fractions of a pixel don't repaint it.
      const [left, top] = [there.left - here.left, there.top - here.top].map(Math.round)
      const building = built < ASSEMBLY_MS
      const lit = building || (strikes.length > 0 && !reduced?.matches)
      const view = [stage.view.pitch, stage.camera.scale, left, top].join(' ')
      if (!resized && !lit && !floorLit && view === floorView) return
      floorLit = lit
      floorView = view
      floorContext.setTransform(density, 0, 0, density, 0, 0)
      floorContext.clearRect(0, 0, width, height)
      floorContext.translate(left, top)
      floorContext.lineJoin = 'round'
      const radii = building ? FLOOR_RADII.filter((radius) => radius < assembly.reach) : FLOOR_RADII
      const rings = radii.map((radius) => ({
        outline: circle(1015, 596, radius, 90),
        lights: [...(building ? frontAt(radius) : []), ...lightAt(radius - 400, now)],
      }))
      grooves(floorContext, rings, -bodyThickness)
    }

    /** The computer key that plays a pad, lying flat on it. */
    const letter = (shape: StagePad, key: number, press: number, lit: number, now: number) => {
      if (!lettersFrom) return
      const wait = LETTERS_WAIT_MS + Math.abs(key - lettersFrom.key) * LETTERS_STEP_MS
      const shown = reduced?.matches ? 1 : (now - lettersFrom.at - wait) / LETTERS_FADE_MS
      if (shown <= 0) return
      context.save()
      context.transform(...onPad(stage, shape, press))
      context.font = `600 ${LETTER_SIZE}px ${typeface}`
      context.textAlign = 'center'
      context.textBaseline = 'middle'
      context.globalAlpha = Math.min(1, shown)
      context.fillStyle = lit > 0.35 ? palette.well : palette.letter
      // Capitals sit a little above the middle of their line.
      context.fillText(latest.current.letters[key], 0, LETTER_SIZE * 0.07)
      context.restore()
    }

    const pad = (shape: StagePad, key: number | null, now: number, lift = 0) => {
      const has = key !== null && latest.current.playable[key]
      let lit = 0
      for (const strike of strikes) {
        if (strike.key === key) lit = Math.max(lit, 1 - (now - strike.at) / LIT_MS)
      }
      const press = lit * 16
      const top = solid(
        shape.outline,
        shape.base + lift,
        shape.top - press + lift,
        has || key === null ? palette.ink : palette.faint,
      )
      if (key !== null && lit > 0) {
        context.save()
        context.globalAlpha = lit
        context.shadowColor = palette.pads[key]
        context.shadowBlur = 14 * lit
        fill(top, palette.pads[key])
        stroke(top, palette.pads[key])
        context.restore()
      }
      if (key !== null && has) letter(shape, key, press, lit, now)
      if (key !== null && key === latest.current.focused) stroke(top, palette.focus, 4)
    }

    const draw = (now: number) => {
      const width = canvas.clientWidth
      const height = canvas.clientHeight
      const density = window.devicePixelRatio || 1
      fit(canvas, width, height, density)
      context.setTransform(density, 0, 0, density, 0, 0)
      context.clearRect(0, 0, width, height)
      context.lineJoin = 'round'
      context.lineCap = 'round'
      stage = stageAt(elapsed, width, height, drag)
      strikes = strikes.filter(({ at }) => now - at < SPREAD_MS)

      assembly = assemblyAt(built)
      const { fittings } = assembly

      drawFloor(now, density)
      piece(assembly.body, (lift) => solid(stageBody, lift - bodyThickness, lift, palette.ink))
      piece(fittings, () => {
        for (const slit of slits) stroke(place(stage, roundedRect(slit, 2), 0), palette.ink, 1)
        for (const well of wells) {
          const outline = place(stage, roundedRect(well, 2), 0)
          fill(outline, palette.well)
          stroke(outline, palette.ink, 1)
        }
      })
      platters.forEach(({ x, y, r }, index) => {
        piece(assembly.platters[index], (lift) => {
          const top = 14 + lift
          solid(circle(x, y, r, 64), lift, top, palette.ink)
          const rings = Array.from({ length: 12 }, (_, ring) => {
            const reach = 0.34 + ring * 0.055
            return { outline: circle(x, y, r * reach, 64), lights: lightAt(reach * 900, now) }
          })
          grooves(context, rings, top)
          stroke(place(stage, circle(x, y, r * 0.26, 32), top), palette.ink, 1.2)
          const angle = angles[index] - assembly.spin * Math.sign(PLATTER_SPEEDS[index])
          const mark = [0.72, 0.93].map((reach) =>
            toModel(x + Math.sin(angle) * r * reach, y - Math.cos(angle) * r * reach),
          )
          stroke(place(stage, mark, top), palette.mark, 3, false)
        })
      })
      piece(fittings, () => {
        for (const { x, y, r } of buttons) solid(circle(x, y, r, 16), 0, 10, palette.ink, 1.2)
      })

      // Each row from its far end, so a nearer key stands in front of the one behind it.
      const keys = [...stagePads.keys()]
      if (stage.view.yaw < 0) keys.reverse()
      const padRow = (black: boolean) => {
        for (const key of keys) {
          if (stagePads[key].black !== black) continue
          piece(assembly.pads[key], (lift) => pad(stagePads[key], key, now, lift))
        }
      }
      const fn = () => piece(assembly.pads[13], (lift) => pad(stageFn, null, now, lift))
      padRow(true)
      piece(fittings, () => {
        const glass = place(stage, roundedRect(screen, 2), 0)
        fill(glass, palette.well)
        stroke(glass, palette.ink)
      })
      const loud = strikes.reduce(
        (level, { at }) => Math.max(level, 1 - (now - at) / (LIT_MS * 2)),
        0,
      )
      const [left, top, across, down] = screen
      const wave = Array.from({ length: 61 }, (_, index) => {
        const at = index / 60
        const swing = Math.sin(at * Math.PI) * (15 + 29 * loud) * assembly.wave
        const y = swing * Math.sin(at * 26 + elapsed * 3) * Math.cos(at * 9 - elapsed * 1.2)
        return toModel(left + 20 + at * (across - 40), top + down / 2 + y)
      })
      piece(fittings, () => stroke(place(stage, wave, 1), palette.focus, 1.6, false))
      if (stage.view.yaw < 0) fn()
      padRow(false)
      if (stage.view.yaw >= 0) fn()
    }

    const still = () => latest.current.paused || (reduced?.matches ?? false)
    const tick = (now: number) => {
      if (still() || latest.current.focused !== null) finishAssembly()
      const swaying = built >= ASSEMBLY_MS && strikes.length === 0 && !grab && drag === NO_DRAG
      if (swaying && last !== 0 && now - last < SWAY_FRAME_MS) {
        frame = requestAnimationFrame(tick)
        return
      }
      const seconds = last === 0 ? 0 : Math.min(now - last, LONGEST_STEP_MS) / 1000
      last = now
      // Coming back to Home part-way through finds it in place.
      assembled = true
      built += seconds * 1000
      if (!still()) {
        elapsed += seconds
        PLATTER_SPEEDS.forEach((speed, index) => {
          angles[index] += speed * seconds
        })
        if (!grab?.turning && now - draggedAt > HOLD_AFTER_DRAG_MS) {
          const keep = Math.max(0, 1 - seconds * EASE_BACK_PER_SECOND)
          const next = { pitch: drag.pitch * keep, yaw: drag.yaw * keep }
          drag = Math.abs(next.pitch) + Math.abs(next.yaw) < 0.001 ? NO_DRAG : next
        }
      }
      draw(now)
      frame = !still() || strikes.length > 0 ? requestAnimationFrame(tick) : 0
    }
    /** Draws from now on: until nothing moves, or once when nothing does. */
    const refresh = () => {
      if (frame || document.hidden) return
      last = 0
      frame = requestAnimationFrame(tick)
    }
    const onVisibility = () => {
      cancelAnimationFrame(frame)
      frame = 0
      refresh()
    }
    refreshRef.current = refresh
    strikeRef.current = (key, showLetters) => {
      finishAssembly()
      const strike = { key, at: performance.now() }
      strikes = [...strikes.slice(-9), strike]
      if (showLetters) lettersFrom ??= strike
      refresh()
    }

    const under = (event: PointerEvent) => {
      const box = canvas.getBoundingClientRect()
      const key = padAt(stage, event.clientX - box.left, event.clientY - box.top)
      return key !== null && latest.current.playable[key] ? key : null
    }
    // The pad each pointer holds down.
    const holding = new Map<number, number>()
    const onDown = (event: PointerEvent) => {
      if (event.button !== 0) return
      canvas.setPointerCapture?.(event.pointerId)
      finishAssembly()
      const far = event.clientY - canvas.getBoundingClientRect().top < stage.camera.y
      grab ??= { id: event.pointerId, x: event.clientX, y: event.clientY, far, turning: false }
      const key = under(event)
      if (key === null) return
      holding.set(event.pointerId, key)
      latest.current.onPress(key, event.pointerType === 'touch')
    }
    const onMove = (event: PointerEvent) => {
      if (grab?.id === event.pointerId) {
        const [dx, dy] = [event.clientX - grab.x, event.clientY - grab.y]
        if (grab.turning || Math.hypot(dx, dy) > DRAG_SLOP) {
          drag = dragBy(elapsed, drag, dx, dy, grab.far)
          grab = { ...grab, x: event.clientX, y: event.clientY, turning: true }
          canvas.style.cursor = 'grabbing'
          refresh()
          return
        }
      }
      canvas.style.cursor = under(event) === null ? '' : 'pointer'
    }
    const onUp = (event: PointerEvent) => {
      if (grab?.id === event.pointerId) {
        if (grab.turning) {
          draggedAt = performance.now()
          canvas.style.cursor = ''
        }
        grab = null
      }
      const key = holding.get(event.pointerId)
      if (key === undefined) return
      holding.delete(event.pointerId)
      latest.current.onRelease(key)
    }

    const resize = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(refresh)
    resize?.observe(canvas)
    resize?.observe(floor)
    refresh()
    reduced?.addEventListener('change', refresh)
    document.addEventListener('visibilitychange', onVisibility)
    canvas.addEventListener('pointerdown', onDown)
    canvas.addEventListener('pointermove', onMove)
    canvas.addEventListener('pointerup', onUp)
    canvas.addEventListener('pointercancel', onUp)
    return () => {
      cancelAnimationFrame(frame)
      refreshRef.current = () => {}
      strikeRef.current = () => {}
      resize?.disconnect()
      reduced?.removeEventListener('change', refresh)
      document.removeEventListener('visibilitychange', onVisibility)
      canvas.removeEventListener('pointerdown', onDown)
      canvas.removeEventListener('pointermove', onMove)
      canvas.removeEventListener('pointerup', onUp)
      canvas.removeEventListener('pointercancel', onUp)
    }
  }, [floorRef])

  return (
    <div aria-hidden="true" className={className}>
      <canvas
        ref={canvasRef}
        data-pads
        className="absolute inset-0 block size-full cursor-grab touch-pan-y touch-pinch-zoom select-none"
      />
    </div>
  )
}
