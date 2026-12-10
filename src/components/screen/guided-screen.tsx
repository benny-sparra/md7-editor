/**
 * A screen with the "Learn the MD-7" notes on it: a numbered marker over each thing a note is
 * about, the notes beside it, and the device with the note's control picked out. The list is the
 * real content; the markers are a second way into it, and the drawing is decoration.
 */
import { useId, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { GUIDE_NOTES, findGuideBoxes, type GuideBox, type GuidePage } from '@/lib/screen/guide'
import { SCREEN_HEIGHT, SCREEN_WIDTH, type ScreenTree } from '@/lib/screen/tree'
import { cn } from '@/lib/utils'
import { Md7Device, keyCapClass } from '@/components/device/md7-device'
import { useRoving } from '@/components/ui/use-roving'
import { ScreenView } from './screen-view'

const percent = (part: number, whole: number) => `${(part / whole) * 100}%`

const position = (box: GuideBox) => ({
  left: percent(box.x, SCREEN_WIDTH),
  top: percent(box.y, SCREEN_HEIGHT),
  width: percent(box.width, SCREEN_WIDTH),
  height: percent(box.height, SCREEN_HEIGHT),
})

const numberClass =
  'flex size-4 shrink-0 items-center justify-center rounded-full text-[10px] leading-none font-bold'

export function GuidedScreen({
  tree,
  page,
  label,
  dimmed,
}: {
  tree: ScreenTree
  page: GuidePage
  /** The picture's accessible name, when it isn't the live screen. */
  label?: string
  dimmed?: boolean
}) {
  const { t } = useTranslation()
  const idBase = useId()
  const notes = GUIDE_NOTES[page]
  const boxes = findGuideBoxes(tree, notes)
  const numbered = notes.map((note, index) => ({
    ...note,
    number: index + 1,
    title: t(`screen.guide.notes.${page}.${note.id}.title`),
    box: boxes.get(note.id),
  }))
  const marked = numbered.flatMap(({ box, ...note }) => (box ? [{ ...note, box }] : []))
  const [activeId, setActiveId] = useState<string | null>(null)
  const control = numbered.find((note) => note.id === activeId)?.control
  const markers = useRoving(marked.length)
  const list = useRoving(numbered.length, 'vertical')

  return (
    <div className="grid items-start gap-3 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
      <div className="flex min-w-0 flex-col gap-3">
        <ScreenView
          tree={tree}
          page={page}
          label={label}
          dimmed={dimmed}
          overlay={
            <div
              role="toolbar"
              tabIndex={-1}
              aria-label={t('screen.guide.markers')}
              onKeyDown={markers.onKeyDown}
              className="absolute inset-0"
            >
              {marked.map((note, index) => {
                const active = note.id === activeId
                const props = markers.itemProps(index)
                return (
                  <button
                    key={note.id}
                    type="button"
                    {...props}
                    onFocus={() => {
                      props.onFocus()
                      setActiveId(note.id)
                    }}
                    onPointerEnter={() => setActiveId(note.id)}
                    onClick={() => {
                      setActiveId(note.id)
                      document
                        .getElementById(`${idBase}-${note.id}`)
                        ?.scrollIntoView?.({ block: 'nearest' })
                    }}
                    aria-label={t('screen.guide.marker', {
                      number: note.number,
                      title: note.title,
                    })}
                    aria-describedby={`${idBase}-${note.id}-text`}
                    aria-current={active || undefined}
                    style={position(note.box)}
                    className={cn(
                      'absolute min-h-6 min-w-6 rounded-xs border-accent',
                      active ? 'z-10 border-2 bg-accent/25' : 'border border-dashed',
                    )}
                  >
                    <span
                      aria-hidden
                      className={cn(
                        numberClass,
                        'absolute -top-2 -right-2 bg-accent text-on-accent',
                      )}
                    >
                      {note.number}
                    </span>
                  </button>
                )
              })}
            </div>
          }
        />
        <div aria-hidden className="mx-auto flex w-full max-w-xs flex-col gap-1">
          <Md7Device
            label={t('screen.guide.device')}
            highlight={control === 'keys' ? undefined : control}
            renderKey={(key, black) => (
              <span
                data-key={key}
                className={cn(
                  'block w-full',
                  black ? 'h-6' : 'h-8',
                  keyCapClass(black, control === 'keys'),
                )}
              />
            )}
          />
          <p className="min-h-5 text-center text-xs text-muted-foreground">
            {control && t('screen.guide.control', { control: t(`screen.control.${control}`) })}
          </p>
        </div>
      </div>

      <ol
        aria-label={t('screen.guide.list', { page: t(`screen.page.${page}.title`) })}
        data-roving-group
        className="flex flex-col gap-1.5 lg:max-h-[50vh] lg:overflow-y-auto lg:p-0.5"
      >
        {numbered.map((note, index) => {
          const active = note.id === activeId
          const props = list.itemProps(index)
          const key = `screen.guide.notes.${page}.${note.id}` as const
          return (
            <li
              key={note.id}
              id={`${idBase}-${note.id}`}
              onPointerEnter={() => setActiveId(note.id)}
              className={cn(
                'rounded-xs border p-2',
                active ? 'border-accent bg-raised' : 'border-border',
              )}
            >
              <button
                type="button"
                {...props}
                onFocus={() => {
                  props.onFocus()
                  setActiveId(note.id)
                }}
                onClick={() => setActiveId(note.id)}
                onKeyDown={list.onKeyDown}
                aria-describedby={`${idBase}-${note.id}-text`}
                aria-current={active || undefined}
                className="flex w-full items-center gap-2 text-left text-sm font-medium text-heading"
              >
                <span
                  aria-hidden
                  className={cn(
                    numberClass,
                    note.box
                      ? 'bg-accent text-on-accent'
                      : 'border border-field-edge text-muted-foreground',
                  )}
                >
                  {note.number}
                </span>
                {note.title}
              </button>
              <div
                id={`${idBase}-${note.id}-text`}
                className="mt-1 flex flex-col gap-1 text-sm text-foreground"
              >
                <p>{t(`${key}.shows`)}</p>
                <p>{t('screen.guide.range', { range: t(`${key}.range`) })}</p>
                <p>{t(`${key}.change`)}</p>
                {note.control && (
                  <p className="text-xs text-muted-foreground">
                    {t('screen.guide.control', { control: t(`screen.control.${note.control}`) })}
                  </p>
                )}
                {!note.box && (
                  <p className="text-xs text-muted-foreground">
                    {t(note.anchor ? 'screen.guide.missing' : 'screen.guide.unmarked')}
                  </p>
                )}
              </div>
            </li>
          )
        })}
      </ol>
    </div>
  )
}
