/**
 * Draws a widget tree from Board A as nested boxes at the screen's own 428 × 142 pixels, scaled to
 * fit. Each object clips its children, as LVGL does. Labels are real text, so the picture stays
 * sharp at any size.
 */
import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
  type Ref,
} from 'react'
import { useTranslation } from 'react-i18next'

import { lvglText } from '@/lib/screen/symbols'
import {
  SCREEN_HEIGHT,
  SCREEN_WIDTH,
  screenTexts,
  type ArcStroke,
  type ScreenNode,
  type ScreenTree,
} from '@/lib/screen/tree'

const colour = (rgb: string, opacity = 255) =>
  `#${rgb}${opacity < 255 ? opacity.toString(16).padStart(2, '0') : ''}`

const widthOf = (n: ScreenNode) => n.x2 - n.x1 + 1
const heightOf = (n: ScreenNode) => n.y2 - n.y1 + 1
const radiusOf = (n: ScreenNode) => Math.min(n.radius, Math.min(widthOf(n), heightOf(n)) / 2)

/** The background and border every object can have. LVGL draws the border inside the box. */
function Box({ node }: { node: ScreenNode }) {
  const background = node.backgroundOpacity > 0
  const border = node.borderWidth > 0 && node.borderOpacity > 0
  if (!background && !border) return null
  const fill = colour(node.background, node.backgroundOpacity)
  const { gradient } = node
  return (
    <div
      className="absolute inset-0 box-border"
      style={{
        borderRadius: radiusOf(node),
        background: !background
          ? undefined
          : gradient
            ? `linear-gradient(${gradient.direction === 'across' ? 'to right' : 'to bottom'}, ${fill}, ${colour(gradient.colour, node.backgroundOpacity)})`
            : fill,
        border: border
          ? `${node.borderWidth}px solid ${colour(node.borderColour, node.borderOpacity)}`
          : undefined,
      }}
    />
  )
}

function arcPath(cx: number, cy: number, r: number, from: number, to: number) {
  let sweep = (((to - from) % 360) + 360) % 360
  if (sweep === 0 && to !== from) sweep = 360
  if (sweep === 0 || r <= 0) return null
  const point = (deg: number) => {
    const rad = (deg * Math.PI) / 180
    return `${(cx + r * Math.cos(rad)).toFixed(2)} ${(cy + r * Math.sin(rad)).toFixed(2)}`
  }
  // A full circle is two half arcs: one arc command can't start and end on the same point.
  if (sweep >= 360) {
    return `M ${point(from)} A ${r} ${r} 0 1 1 ${point(from + 180)} A ${r} ${r} 0 1 1 ${point(from)}`
  }
  return `M ${point(from)} A ${r} ${r} 0 ${sweep > 180 ? 1 : 0} 1 ${point(from + sweep)}`
}

function ArcShape({ node }: { node: ScreenNode }) {
  const arc = node.arc
  if (!arc) return null
  const w = widthOf(node)
  const h = heightOf(node)
  const stroke = (s: ArcStroke, from: number, to: number) => {
    if (s.width <= 0 || s.opacity <= 0) return null
    const d = arcPath(w / 2, h / 2, Math.min(w, h) / 2 - s.width / 2, from, to)
    return d ? (
      <path
        d={d}
        fill="none"
        stroke={colour(s.colour, s.opacity)}
        strokeWidth={s.width}
        strokeLinecap="round"
      />
    ) : null
  }
  return (
    <svg className="absolute inset-0 overflow-visible" width={w} height={h}>
      {stroke(arc.track, arc.backgroundStart + arc.rotation, arc.backgroundEnd + arc.rotation)}
      {stroke(arc.indicator, arc.start + arc.rotation, arc.end + arc.rotation)}
    </svg>
  )
}

function LineShape({ node }: { node: ScreenNode }) {
  const line = node.line
  if (!line || line.points.length < 2 || line.width <= 0) return null
  return (
    <svg
      className="absolute inset-0 overflow-visible"
      width={widthOf(node)}
      height={heightOf(node)}
    >
      <polyline
        points={line.points.map(([x, y]) => `${x},${y}`).join(' ')}
        fill="none"
        stroke={colour(line.colour, line.opacity)}
        strokeWidth={line.width}
        strokeLinecap={line.rounded ? 'round' : 'butt'}
        strokeLinejoin={line.rounded ? 'round' : 'miter'}
      />
    </svg>
  )
}

function BarFill({ node }: { node: ScreenNode }) {
  const bar = node.bar
  if (!bar) return null
  const span = Math.max(1, bar.max - bar.min)
  const at = (value: number) => Math.min(1, Math.max(0, (value - bar.min) / span))
  // A symmetrical bar fills from zero towards the value; a plain one from the minimum.
  const from = bar.symmetrical ? at(Math.min(Math.max(0, bar.min), bar.max)) : 0
  const to = at(bar.value)
  const [start, end] = from < to ? [from, to] : [to, from]
  if (end - start <= 0) return null
  const horizontal = widthOf(node) >= heightOf(node)
  const style: CSSProperties = horizontal
    ? { left: `${start * 100}%`, width: `${(end - start) * 100}%`, top: 0, bottom: 0 }
    : { bottom: `${start * 100}%`, height: `${(end - start) * 100}%`, left: 0, right: 0 }
  return (
    <div
      className="absolute"
      style={{ ...style, borderRadius: radiusOf(node), background: colour(bar.colour) }}
    />
  )
}

/** Text wider than its box by more than this is cut off on the MD-7 too. */
const SQUEEZE_MIN = 0.75

function Label({ node }: { node: ScreenNode }) {
  const lineHeight = node.fontSize + 2
  const wraps = heightOf(node) >= lineHeight * 2
  const text = lvglText(node.text)
  const width = widthOf(node)
  const ref = useRef<HTMLSpanElement>(null)
  // The MD-7 sizes its labels for its own, narrower font.
  useLayoutEffect(() => {
    const span = ref.current
    if (!span) return
    const fit = width / span.offsetWidth
    const squeeze = !wraps && fit < 1 && fit >= SQUEEZE_MIN
    span.style.transform = squeeze ? `scaleX(${fit})` : ''
  }, [text, width, wraps, node.fontSize])
  return (
    <div
      className="absolute inset-0 overflow-hidden font-medium"
      style={{
        color: colour(node.textColour),
        fontSize: node.fontSize,
        lineHeight: `${lineHeight}px`,
        textAlign: node.textAlign,
        whiteSpace: wraps ? 'pre-wrap' : 'pre',
      }}
    >
      <span ref={ref} className={wraps ? undefined : 'inline-block origin-left'}>
        {text}
      </span>
    </div>
  )
}

function Node({
  node,
  parent,
  children,
}: {
  node: ScreenNode
  parent: ScreenNode | undefined
  children: ReactNode
}) {
  return (
    <div
      className="absolute overflow-hidden"
      style={{
        left: node.x1 - (parent?.x1 ?? 0),
        top: node.y1 - (parent?.y1 ?? 0),
        width: widthOf(node),
        height: heightOf(node),
        opacity: node.opacity < 255 ? node.opacity / 255 : undefined,
        borderRadius: node.clipCorner ? radiusOf(node) : undefined,
      }}
    >
      <Box node={node} />
      {node.kind === 'arc' && <ArcShape node={node} />}
      {node.kind === 'line' && <LineShape node={node} />}
      {node.kind === 'bar' && <BarFill node={node} />}
      {node.kind === 'label' && <Label node={node} />}
      {children}
    </div>
  )
}

function renderTree(tree: ScreenTree) {
  const children = new Map<number, ScreenNode[]>()
  for (const node of tree.nodes) {
    const list = children.get(node.parent)
    if (list) list.push(node)
    else children.set(node.parent, [node])
  }
  const draw = (node: ScreenNode): ReactNode => (
    <Node key={node.index} node={node} parent={tree.nodes[node.parent]}>
      {children.get(node.index)?.map(draw)}
    </Node>
  )
  return children.get(-1)?.map(draw)
}

/** Follows the element's width, for scaling the screen to fit. */
function useWidth() {
  const ref = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(SCREEN_WIDTH * 1.5)
  // Before the first paint, so a new picture doesn't start at the wrong size.
  useLayoutEffect(() => {
    const measured = ref.current?.clientWidth
    if (measured) setWidth(measured)
  }, [])
  useEffect(() => {
    const element = ref.current
    if (!element || typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(([entry]) => {
      if (entry) setWidth(entry.contentRect.width)
    })
    observer.observe(element)
    return () => observer.disconnect()
  }, [])
  return [ref, width] as const
}

export function ScreenView({
  tree,
  label,
  texts: given,
  canvas,
  overlay,
}: {
  tree: ScreenTree | null
  /** The picture's accessible name. */
  label: string
  /** The text on the screen, where there is no tree to read it from. */
  texts?: readonly string[]
  /** Draws pixels on this instead of a tree. */
  canvas?: Ref<HTMLCanvasElement>
  /** Drawn over the picture, in a box of the same size. */
  overlay?: ReactNode
}) {
  const { t } = useTranslation()
  const descriptionId = useId()
  const [ref, width] = useWidth()
  const scale = width / SCREEN_WIDTH
  const texts = tree ? screenTexts(tree).map(lvglText) : (given ?? [])

  return (
    <div className="rounded-sm border border-border-strong bg-well p-2">
      <div className="relative">
        <div
          ref={ref}
          role="img"
          aria-label={label}
          aria-describedby={descriptionId}
          className="relative overflow-hidden rounded-xs bg-black"
          style={{ height: SCREEN_HEIGHT * scale }}
        >
          {!tree && canvas && (
            <canvas
              ref={canvas}
              width={SCREEN_WIDTH}
              height={SCREEN_HEIGHT}
              className="size-full [image-rendering:pixelated]"
            />
          )}
          {tree && (
            <div
              style={{
                position: 'absolute',
                width: SCREEN_WIDTH,
                height: SCREEN_HEIGHT,
                transform: `scale(${scale})`,
                transformOrigin: '0 0',
              }}
            >
              {renderTree(tree)}
            </div>
          )}
        </div>
        {overlay}
      </div>
      <p id={descriptionId} className="sr-only">
        {texts.length ? t('screen.text', { text: texts.join(', ') }) : t('screen.textNone')}
      </p>
    </div>
  )
}
