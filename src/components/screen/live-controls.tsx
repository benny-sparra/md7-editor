/**
 * What the live pages of the MD-7 Screen share: invisible native controls laid over the things the
 * MD-7 draws, and the line under the picture that says what they do, or what went wrong. The MD-7
 * redraws the picture itself as its values change (`useParams`).
 */
import { useId, useRef, type ComponentProps, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'

import type { useParams } from '@/hooks/use-params'
import type { ParamDef } from '@/lib/params/types'
import type { GuideBox } from '@/lib/screen/guide'
import type { ScreenTree } from '@/lib/screen/tree'
import { errorMessage, paramProblem, paramValue, tKey } from '@/components/messages'
import { useDragValue } from '@/components/ui/use-drag-value'
import { cn } from '@/lib/utils'
import { screenPosition } from './screen-position'
import { ScreenView } from './screen-view'

/** The live picture, as `ScreenView` takes it. */
export type LivePicture = { tree: ScreenTree } & Omit<
  ComponentProps<typeof ScreenView>,
  'tree' | 'overlay'
>

export type SetParam = (def: ParamDef, value: number) => void

/** Pixels of vertical drag for a dial's whole range, as the editor's own knobs. */
const DRAG_PIXELS = 160

/** A control's place on the picture, outlined while it is pointed at or has focus. */
export function Spot({
  box,
  className,
  children,
  ...handlers
}: { box: GuideBox; children: ReactNode } & ComponentProps<'div'>) {
  return (
    <div
      {...handlers}
      style={screenPosition(box)}
      className={cn(
        'absolute rounded-xs hover:bg-accent/15 hover:outline-1 hover:outline-accent has-focus-visible:outline-2 has-focus-visible:outline-glow',
        className,
      )}
    >
      {children}
    </div>
  )
}

/** A slider that its spot drags. */
export const sliderClass =
  'pointer-events-none absolute inset-0 size-full appearance-none opacity-0'
/** A control that is pressed itself. */
export const pressClass = 'absolute inset-0 size-full cursor-pointer opacity-0'

export function useValueText(def: ParamDef, value: number) {
  const { t, i18n } = useTranslation()
  return paramValue(t, def.format(value), i18n.language)
}

/** A value dragged up or down, or turned from the keyboard. */
export function DialSpot({
  def,
  value,
  box,
  className,
  set,
}: {
  def: ParamDef
  value: number
  box: GuideBox
  className?: string
  set: SetParam
}) {
  const { t } = useTranslation()
  const hintId = useId()
  // Bend springs back, as the disc does, so the MD-7 is never left out of tune.
  const springs = def.id === 'bend'
  const bent = useRef(false)
  const { input, commit, handlers } = useDragValue({
    value,
    min: def.min,
    max: def.max,
    pixels: DRAG_PIXELS,
    onValueChange: (next) => {
      bent.current = springs
      set(def, next)
    },
  })
  const spring = () => {
    if (!bent.current) return
    bent.current = false
    set(def, 0)
  }
  return (
    <Spot
      box={box}
      className={cn('cursor-ns-resize touch-none', className)}
      {...handlers}
      onPointerUp={() => {
        handlers.onPointerUp()
        spring()
      }}
      onPointerCancel={() => {
        handlers.onPointerCancel()
        spring()
      }}
    >
      <input
        ref={input}
        type="range"
        min={def.min}
        max={def.max}
        value={value}
        aria-label={tKey(t, def.labelKey)}
        aria-valuetext={useValueText(def, value)}
        aria-describedby={springs ? hintId : undefined}
        onChange={(event) => commit(Number(event.target.value))}
        onBlur={spring}
        className={sliderClass}
      />
      {springs && (
        <span id={hintId} className="sr-only">
          {t('screen.live.bendSprings')}
        </span>
      )}
    </Spot>
  )
}

/** The picture with its controls over it, once the MD-7's values have been read. */
export function LiveControls({
  picture,
  link: { status, error, problem },
  params,
  hint,
  note,
  room = 'min-h-15 sm:min-h-10',
  children,
}: {
  picture: LivePicture
  link: ReturnType<typeof useParams>
  /** The page's parameters, for the name of one the MD-7 refused. */
  params: readonly ParamDef[]
  /** What the controls do. */
  hint: string | null
  /** Said in place of the hint, such as why a control is locked. */
  note?: string | null
  /** The height kept for the hint and any message in its place. */
  room?: string
  children: ReactNode
}) {
  const { t, i18n } = useTranslation()
  const ready = status === 'ready'
  const message =
    status === 'failed'
      ? errorMessage(t, error ?? 'unknown')
      : (note ?? (problem && paramProblem(t, problem, params, i18n.language)))
  return (
    <>
      <ScreenView
        {...picture}
        overlay={ready && <div className="absolute inset-0">{children}</div>}
      />
      {/* Room for a message is kept, so one arriving moves nothing. */}
      <div className={cn('mt-2 text-sm text-muted-foreground', room)}>
        <p role="status" className="text-foreground empty:hidden">
          {message}
        </p>
        {ready && !message && <p>{hint}</p>}
      </div>
    </>
  )
}
