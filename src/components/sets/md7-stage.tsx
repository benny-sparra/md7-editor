import { useEffect, useImperativeHandle, useRef, type Ref } from 'react'

import {
  padAt,
  place,
  stageAt,
  stageBody,
  stageFn,
  stagePads,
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
/** How long a struck pad stays lit, and how long its light takes to cross the grooves. */
const LIT_MS = 420
const SPREAD_MS = 2400
/** How far the light travels in a second, and the width of its front, in the model's units. */
const SPREAD_SPEED = 1500
const SPREAD_WIDTH = 230
/** The floor's grooves, centred on the point the device turns about, so the sway leaves them be. */
const FLOOR_RADII = Array.from({ length: 38 }, (_, index) => 500 + index * 74)
/** Each pad's colour when it's struck, from C4 up. */
const PAD_COLOURS = [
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

export interface Md7StageHandle {
  /** Lights a pad and sends its light out across the grooves. */
  strike: (key: number) => void
}

interface Md7StageProps {
  ref?: Ref<Md7StageHandle>
  /** Whether each pad has a sample; one without is drawn faintly and can't be struck. */
  playable: readonly boolean[]
  /** The pad with keyboard focus, which its hidden button can't show. */
  focused: number | null
  /** Holds the sway and the platters still. Reduced motion does too. */
  paused: boolean
  onPress: (key: number) => void
  onRelease: (key: number) => void
  className?: string
}

/**
 * Home's MD-7, drawn as key lines on a platter's grooves, swaying slowly. A struck pad lights in its
 * own colour and a soft light runs out over the grooves; with reduced motion only the pad lights.
 * Hidden from assistive technology: the pads' buttons are beside it, in `SetsHero`.
 */
export function Md7Stage({
  ref,
  playable,
  focused,
  paused,
  onPress,
  onRelease,
  className,
}: Md7StageProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const floorRef = useRef<HTMLCanvasElement>(null)
  const latest = useRef({ playable, focused, paused, onPress, onRelease })
  const strikeRef = useRef<(key: number) => void>(() => {})
  const refreshRef = useRef<() => void>(() => {})
  useImperativeHandle(ref, () => ({ strike: (key) => strikeRef.current(key) }), [])

  useEffect(() => {
    latest.current = { playable, focused, paused, onPress, onRelease }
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
      faint: token('--color-field-edge'),
      groove: token('--color-chrome-groove'),
      light: token('--color-muted-foreground'),
      mark: token('--color-accent'),
      focus: token('--color-glow'),
      surface: token('--color-surface'),
      well: token('--color-background'),
      pads: PAD_COLOURS.map(token),
    }
    const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)')
    // Start part-way round, so the marks aren't both at twelve o'clock.
    const angles = [0.6, 2.4]
    let elapsed = 0
    let last = 0
    let frame = 0
    let strikes: { key: number; at: number }[] = []
    let stage: Stage = stageAt(0, 1, 1)
    // Whether the floor was last painted with light on it, which the next painting clears.
    let floorLit = false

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

    /** How brightly the light of the pads struck lately falls at a distance from the middle. */
    const lightAt = (distance: number, now: number) => {
      if (reduced?.matches) return 0
      let light = 0
      for (const { at } of strikes) {
        const age = now - at
        const front = (age / 1000) * SPREAD_SPEED
        const near = Math.exp(-(((distance - front) / SPREAD_WIDTH) ** 2))
        light = Math.max(light, near * Math.max(0, 1 - age / SPREAD_MS))
      }
      return light * 0.6
    }
    /** Rings about a point: all of them in one stroke, then again each one that light falls on. */
    const grooves = (
      on: CanvasRenderingContext2D,
      rings: readonly { outline: readonly Vec2[]; light: number }[],
      height: number,
    ) => {
      const placed = rings.map(({ outline, light }) => ({
        points: place(stage, outline, height),
        light,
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
      on.strokeStyle = palette.light
      for (const { points, light } of placed) {
        if (light < 0.02) continue
        on.globalAlpha = light
        on.lineWidth = 1.2 + light * 0.5
        on.beginPath()
        ring(points)
        on.stroke()
      }
      on.globalAlpha = 1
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

    /** Paints the floor when its size or the light on it changes, not on every frame. */
    const drawFloor = (now: number, width: number, height: number, density: number) => {
      const resized = fit(floor, width, height, density)
      const lit = strikes.length > 0 && !reduced?.matches
      if (!resized && !lit && !floorLit) return
      floorLit = lit
      floorContext.setTransform(density, 0, 0, density, 0, 0)
      floorContext.clearRect(0, 0, width, height)
      floorContext.lineJoin = 'round'
      const rings = FLOOR_RADII.map((radius) => ({
        outline: circle(1015, 596, radius, 90),
        light: lightAt(radius - 400, now),
      }))
      grooves(floorContext, rings, -bodyThickness)
    }

    const pad = (shape: StagePad, key: number | null, now: number) => {
      const has = key !== null && latest.current.playable[key]
      let lit = 0
      for (const strike of strikes) {
        if (strike.key === key) lit = Math.max(lit, 1 - (now - strike.at) / LIT_MS)
      }
      const press = lit * 16
      const top = solid(
        shape.outline,
        shape.base,
        shape.top - press,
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
      stage = stageAt(elapsed, width, height)
      strikes = strikes.filter(({ at }) => now - at < SPREAD_MS)

      drawFloor(now, width, height, density)
      solid(stageBody, -bodyThickness, 0, palette.ink)
      for (const slit of slits) stroke(place(stage, roundedRect(slit, 2), 0), palette.ink, 1)
      for (const well of wells) {
        const outline = place(stage, roundedRect(well, 2), 0)
        fill(outline, palette.well)
        stroke(outline, palette.ink, 1)
      }
      platters.forEach(({ x, y, r }, index) => {
        const top = 14
        solid(circle(x, y, r, 64), 0, top, palette.ink)
        const rings = Array.from({ length: 12 }, (_, ring) => {
          const reach = 0.34 + ring * 0.055
          return { outline: circle(x, y, r * reach, 64), light: lightAt(reach * 900, now) }
        })
        grooves(context, rings, top)
        stroke(place(stage, circle(x, y, r * 0.26, 32), top), palette.ink, 1.2)
        const angle = angles[index]
        const mark = [0.72, 0.93].map((reach) =>
          toModel(x + Math.sin(angle) * r * reach, y - Math.cos(angle) * r * reach),
        )
        stroke(place(stage, mark, top), palette.mark, 3, false)
      })
      for (const { x, y, r } of buttons) solid(circle(x, y, r, 16), 0, 10, palette.ink, 1.2)

      stagePads.forEach((shape, key) => {
        if (shape.black) pad(shape, key, now)
      })
      const glass = place(stage, roundedRect(screen, 2), 0)
      fill(glass, palette.well)
      stroke(glass, palette.ink)
      const loud = strikes.reduce(
        (level, { at }) => Math.max(level, 1 - (now - at) / (LIT_MS * 2)),
        0,
      )
      const [left, top, across, down] = screen
      const wave = Array.from({ length: 61 }, (_, index) => {
        const at = index / 60
        const swing = Math.sin(at * Math.PI) * (15 + 29 * loud)
        const y = swing * Math.sin(at * 26 + elapsed * 3) * Math.cos(at * 9 - elapsed * 1.2)
        return toModel(left + 20 + at * (across - 40), top + down / 2 + y)
      })
      stroke(place(stage, wave, 1), palette.focus, 1.6, false)
      stagePads.forEach((shape, key) => {
        if (!shape.black) pad(shape, key, now)
      })
      pad(stageFn, null, now)
    }

    const still = () => latest.current.paused || (reduced?.matches ?? false)
    const tick = (now: number) => {
      if (strikes.length === 0 && last !== 0 && now - last < SWAY_FRAME_MS) {
        frame = requestAnimationFrame(tick)
        return
      }
      const seconds = last === 0 ? 0 : Math.min(now - last, LONGEST_STEP_MS) / 1000
      last = now
      if (!still()) {
        elapsed += seconds
        PLATTER_SPEEDS.forEach((speed, index) => {
          angles[index] += speed * seconds
        })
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
    strikeRef.current = (key) => {
      strikes = [...strikes.slice(-9), { key, at: performance.now() }]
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
      const key = event.button === 0 ? under(event) : null
      if (key === null) return
      canvas.setPointerCapture?.(event.pointerId)
      holding.set(event.pointerId, key)
      latest.current.onPress(key)
    }
    const onMove = (event: PointerEvent) => {
      canvas.style.cursor = under(event) === null ? '' : 'pointer'
    }
    const onUp = (event: PointerEvent) => {
      const key = holding.get(event.pointerId)
      if (key === undefined) return
      holding.delete(event.pointerId)
      latest.current.onRelease(key)
    }

    const resize = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(refresh)
    resize?.observe(canvas)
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
  }, [])

  return (
    <div aria-hidden="true" className={className}>
      <canvas ref={floorRef} className="absolute inset-0 block size-full" />
      <canvas
        ref={canvasRef}
        data-pads
        className="absolute inset-0 block size-full touch-manipulation select-none"
      />
    </div>
  )
}
