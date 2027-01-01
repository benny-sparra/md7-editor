/**
 * A screen with the help notes on it: a numbered marker over each thing a note is
 * about, and under the screen the device, with the note's control picked out, beside the one note
 * that is picked. Notes with nothing to mark on the screen get a button below it. The markers and
 * those buttons are one toolbar; the drawing is decoration.
 */
import { useId, useState, type ComponentProps } from 'react'
import { useTranslation } from 'react-i18next'

import {
  GUIDE_NOTES,
  findGuideBoxes,
  type GuideNote,
  type GuideNoteKey,
  type GuidePage,
} from '@/lib/screen/guide'
import type { ScreenTree } from '@/lib/screen/tree'
import { cn } from '@/lib/utils'
import { Md7Device, keyCapClass } from '@/components/device/md7-device'
import { useRoving } from '@/components/ui/use-roving'
import { screenPosition } from './screen-position'
import { ScreenView } from './screen-view'

const numberClass =
  'flex size-4 shrink-0 items-center justify-center rounded-full text-[10px] leading-none font-bold'

const unmarkedListClass =
  'col-start-1 row-start-1 flex flex-wrap content-start justify-center gap-2'
const unmarkedClass = 'flex min-h-7 items-center gap-1.5 rounded-xs border px-2 text-sm'

/** Pixels alone don't say where anything is, so only fixed places get a marker. */
const NO_TREE: ScreenTree = { nodes: [] }

export function GuidedScreen({
  page,
  ...picture
}: { page: GuidePage } & Omit<ComponentProps<typeof ScreenView>, 'overlay'>) {
  const { t } = useTranslation()
  const idBase = useId()
  const list: GuideNote[] = GUIDE_NOTES[page]
  const boxes = findGuideBoxes(picture.tree ?? NO_TREE, list)
  // Each id came from this page's list, which the types can't tell from the two apart.
  const wordsKey = (id: string) => `screen.guide.notes.${`${page}.${id}` as GuideNoteKey}` as const
  const notes = list.map((note, index) => ({
    ...note,
    number: index + 1,
    title: t(`${wordsKey(note.id)}.title`),
    box: boxes.get(note.id),
  }))
  const [activeId, setActiveId] = useState<string>(notes[0]!.id)
  const control = notes.find((note) => note.id === activeId)?.control
  const roving = useRoving(notes.length)
  // The MD-7 scrolls this list, which moves notes between the picture and the buttons under it.
  const scrolls = page === 'settings' && notes.some((note) => !note.box)

  const noteButton = (note: (typeof notes)[number], index: number) => {
    const props = roving.itemProps(index)
    return {
      ...props,
      onFocus: () => {
        props.onFocus()
        setActiveId(note.id)
      },
      onPointerEnter: () => setActiveId(note.id),
      onClick: () => setActiveId(note.id),
      'aria-label': t('screen.guide.marker', { number: note.number, title: note.title }),
      'aria-describedby': `${idBase}-${note.id}`,
      'aria-current': note.id === activeId || undefined,
    }
  }

  return (
    <div className="flex flex-col gap-2">
      <div
        role="toolbar"
        tabIndex={-1}
        aria-label={t('screen.guide.markers')}
        onKeyDown={roving.onKeyDown}
        className="flex flex-col gap-2"
      >
        <ScreenView
          {...picture}
          overlay={
            <div className="absolute inset-0">
              {notes.map((note, index) =>
                note.box ? (
                  <button
                    key={note.id}
                    type="button"
                    {...noteButton(note, index)}
                    style={screenPosition(note.box)}
                    className={cn(
                      'absolute min-h-6 min-w-6 rounded-xs border-accent',
                      note.id === activeId ? 'z-10 border-2 bg-accent/25' : 'border border-dashed',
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
                ) : null,
              )}
            </div>
          }
        />
        <div className="grid">
          {/* Room for every note's button, so one coming or going moves nothing. */}
          {scrolls && (
            <div aria-hidden className={cn(unmarkedListClass, 'invisible')}>
              {notes.map((note) => (
                <span key={note.id} className={unmarkedClass}>
                  <span className={numberClass}>{note.number}</span>
                  {note.title}
                </span>
              ))}
            </div>
          )}
          <div className={unmarkedListClass}>
            {notes.map((note, index) =>
              note.box ? null : (
                <button
                  key={note.id}
                  type="button"
                  {...noteButton(note, index)}
                  className={cn(
                    unmarkedClass,
                    'text-heading',
                    note.id === activeId ? 'border-accent bg-raised' : 'border-field-edge',
                  )}
                >
                  <span aria-hidden className={cn(numberClass, 'bg-accent text-on-accent')}>
                    {note.number}
                  </span>
                  {note.title}
                </button>
              ),
            )}
          </div>
        </div>
      </div>

      <div className="grid gap-3 sm:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
        <div aria-hidden className="mx-auto w-full max-w-52 self-center sm:max-w-xs">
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
        </div>
        {/* Every note sits in the same cell, so the longest one sets the height for all. */}
        <div className="grid rounded-xs border border-border bg-raised p-2">
          {notes.map((note) => {
            const key = wordsKey(note.id)
            return (
              <div
                key={note.id}
                className={cn('col-start-1 row-start-1', note.id !== activeId && 'invisible')}
              >
                <h3 className="flex items-center gap-2 text-sm font-medium text-heading">
                  <span aria-hidden className={cn(numberClass, 'bg-accent text-on-accent')}>
                    {note.number}
                  </span>
                  {note.title}
                </h3>
                <div
                  id={`${idBase}-${note.id}`}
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
                    <p className="text-xs text-muted-foreground">{t('screen.guide.unmarked')}</p>
                  )}
                </div>
              </div>
            )
          })}
        </div>
      </div>
    </div>
  )
}
