import { useEffect, useRef } from 'react'

import { frameLines, platterSpeeds, viewAt, type WireLine } from '@/lib/md7-wireframe'
import { cn } from '@/lib/utils'

// The longest step one frame takes, so a stalled frame does not jump the platters round.
const longestStepMs = 50
const turnPerPixel = 0.012
const tiltPerPixel = 0.008
// After a drag it holds where it was left for a moment, then eases back into its sway.
const holdAfterDragMs = 1500
const easeBackPerSecond = 1.6

type Stroke = { alpha: number; colour: 'ink' | 'mark'; width: number }

// Hidden detail faintly, the outline in ink, each platter's mark in the accent and thicker.
const strokes: ReadonlyArray<readonly [(line: WireLine) => boolean, Stroke]> = [
  [(line) => line[4] && !line[5], { alpha: 0.25, colour: 'ink', width: 0.75 }],
  [(line) => !line[4] && !line[5], { alpha: 0.85, colour: 'ink', width: 0.9 }],
  [(line) => line[5], { alpha: 1, colour: 'mark', width: 1.75 }],
]

/**
 * The MD-7 as key lines in perspective, swaying slowly, its two platters turning at different
 * speeds. Dragging turns and tilts it. Decoration only: hidden from assistive technology and takes
 * no focus; still with reduced motion, though a drag still turns it. `weight` thickens the lines
 * for a larger drawing.
 */
export function Md7Wireframe({ className, weight = 1 }: { className?: string; weight?: number }) {
  const canvasRef = useRef<HTMLCanvasElement>(null)

  useEffect(() => {
    const canvas = canvasRef.current
    const context = canvas?.getContext('2d')
    if (!canvas || !context) return

    const style = getComputedStyle(canvas)
    const token = (name: string, fallback: string) =>
      style.getPropertyValue(name).trim() || fallback
    const palette = {
      ink: token('--color-chrome-ink', '#f4f1ea'),
      mark: token('--color-accent', '#ff5a1f'),
    }
    const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false
    // Start part-way round, so the marks are not both at twelve o'clock.
    const angles = [0.6, 2.4]
    let elapsed = 0
    let last = 0
    let frame = 0
    // What a drag has added to the sway, and when the last drag ended.
    let drag = { pitch: 0, yaw: 0 }
    let dragging: { x: number; y: number } | null = null
    let releasedAt = 0

    const draw = () => {
      const width = canvas.clientWidth
      const height = canvas.clientHeight
      const density = window.devicePixelRatio || 1
      const pixelWidth = Math.round(width * density)
      const pixelHeight = Math.round(height * density)
      if (canvas.width !== pixelWidth) canvas.width = pixelWidth
      if (canvas.height !== pixelHeight) canvas.height = pixelHeight
      context.setTransform(density, 0, 0, density, 0, 0)
      context.clearRect(0, 0, width, height)
      context.lineJoin = 'round'
      context.lineCap = 'round'
      const lines = frameLines(viewAt(elapsed, drag), width, height, angles)
      for (const [include, stroke] of strokes) {
        context.globalAlpha = stroke.alpha
        context.lineWidth = stroke.width * weight
        context.strokeStyle = palette[stroke.colour]
        context.beginPath()
        for (const line of lines) {
          if (!include(line)) continue
          context.moveTo(line[0], line[1])
          context.lineTo(line[2], line[3])
        }
        context.stroke()
      }
      context.globalAlpha = 1
    }

    const tick = (time: number) => {
      frame = requestAnimationFrame(tick)
      const seconds = last === 0 ? 0 : Math.min(time - last, longestStepMs) / 1000
      last = time
      elapsed += seconds
      platterSpeeds.forEach((speed, index) => {
        angles[index] += speed * seconds
      })
      if (!dragging && time - releasedAt > holdAfterDragMs) {
        const keep = Math.max(0, 1 - seconds * easeBackPerSecond)
        drag = { pitch: drag.pitch * keep, yaw: drag.yaw * keep }
      }
      draw()
    }
    const start = () => {
      if (reduced || frame || document.hidden) return
      last = 0
      frame = requestAnimationFrame(tick)
    }
    const stop = () => {
      cancelAnimationFrame(frame)
      frame = 0
    }
    const onVisibility = () => (document.hidden ? stop() : start())

    const onPointerDown = (event: PointerEvent) => {
      dragging = { x: event.clientX, y: event.clientY }
      canvas.setPointerCapture?.(event.pointerId)
    }
    const onPointerMove = (event: PointerEvent) => {
      if (!dragging) return
      const base = viewAt(elapsed)
      const wanted = {
        pitch: drag.pitch + (event.clientY - dragging.y) * tiltPerPixel,
        yaw: drag.yaw + (event.clientX - dragging.x) * turnPerPixel,
      }
      // Held at the edge of the range rather than winding up past it.
      const view = viewAt(elapsed, wanted)
      drag = { pitch: view.pitch - base.pitch, yaw: view.yaw - base.yaw }
      dragging = { x: event.clientX, y: event.clientY }
      if (!frame) draw()
    }
    const endDrag = () => {
      dragging = null
      releasedAt = performance.now()
    }

    draw()
    start()
    document.addEventListener('visibilitychange', onVisibility)
    canvas.addEventListener('pointerdown', onPointerDown)
    canvas.addEventListener('pointermove', onPointerMove)
    canvas.addEventListener('pointerup', endDrag)
    canvas.addEventListener('pointercancel', endDrag)
    return () => {
      stop()
      document.removeEventListener('visibilitychange', onVisibility)
      canvas.removeEventListener('pointerdown', onPointerDown)
      canvas.removeEventListener('pointermove', onPointerMove)
      canvas.removeEventListener('pointerup', endDrag)
      canvas.removeEventListener('pointercancel', endDrag)
    }
  }, [weight])

  return (
    <canvas
      aria-hidden="true"
      className={cn('block cursor-grab touch-pan-y select-none active:cursor-grabbing', className)}
      ref={canvasRef}
    />
  )
}
