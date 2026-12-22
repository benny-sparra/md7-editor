/**
 * The MD-7's mode menu, drawn as its screen shows it. They are vertical tabs: one tab stop, where
 * the up and down arrows, `Home` and `End` move. Choosing takes Enter, Space or a click, as it can
 * switch the MD-7 in the middle of playing. A window too narrow to have them beside the picture
 * gets a drop-down list instead, so the picture isn't pushed off the bottom.
 */
import { useState } from 'react'
import { useTranslation } from 'react-i18next'

import { MODES, type GuidePage } from '@/lib/screen/guide'
import { cn } from '@/lib/utils'
import { inputClass } from '@/components/ui/controls'
import { useRoving } from '@/components/ui/use-roving'

export function ModeMenu({
  value,
  onChange,
  idBase,
  describedBy,
}: {
  value: GuidePage
  onChange: (page: GuidePage) => void
  /** The caller's panel takes `id={`${idBase}-panel`}`. */
  idBase: string
  /** Says what choosing does, when it does more than change the page. */
  describedBy?: string
}) {
  const { t } = useTranslation()
  const roving = useRoving(MODES.length, 'vertical')
  // The tab stop is the focused tab, and the chosen one again once focus leaves.
  const [focused, setFocused] = useState<GuidePage | null>(null)

  return (
    <>
      <select
        aria-label={t('screen.guide.mode')}
        aria-describedby={describedBy}
        value={value}
        onChange={(event) => onChange(event.target.value as GuidePage)}
        className={cn(inputClass, 'w-full md:hidden')}
      >
        {MODES.map((page) => (
          <option key={page} value={page}>
            {t(`screen.page.${page}.title`)}
          </option>
        ))}
      </select>
      <div
        role="tablist"
        aria-label={t('screen.guide.modes')}
        aria-describedby={describedBy}
        aria-orientation="vertical"
        tabIndex={-1}
        onKeyDown={roving.onKeyDown}
        className="flex flex-col rounded-sm border border-border-strong bg-well p-2 max-md:hidden"
      >
        {MODES.map((page, index) => {
          const selected = page === value
          return (
            <button
              key={page}
              type="button"
              role="tab"
              {...roving.itemProps(index)}
              id={`${idBase}-${page}`}
              aria-selected={selected}
              aria-controls={`${idBase}-panel`}
              tabIndex={page === (focused ?? value) ? 0 : -1}
              onFocus={() => setFocused(page)}
              onBlur={() => setFocused(null)}
              onClick={() => onChange(page)}
              className={cn(
                'cursor-pointer rounded-sm border-2 px-2 py-0.5 text-left text-base font-medium whitespace-nowrap text-heading',
                selected
                  ? 'border-device-menu bg-device-menu/25'
                  : 'border-transparent hover:bg-raised',
              )}
            >
              {t(`screen.page.${page}.title`)}
            </button>
          )
        })}
      </div>
    </>
  )
}
