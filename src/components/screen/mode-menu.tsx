/**
 * The MD-7's mode menu, drawn as its screen shows it, for choosing a page of the guide. They are
 * vertical tabs: one tab stop, where the up and down arrows, `Home` and `End` move and choose.
 */
import { useTranslation } from 'react-i18next'

import { MODES, type GuidePage } from '@/lib/screen/guide'
import { cn } from '@/lib/utils'
import { useRoving } from '@/components/ui/use-roving'

export function ModeMenu({
  value,
  onChange,
  idBase,
}: {
  value: GuidePage
  onChange: (page: GuidePage) => void
  /** The caller's panel takes `id={`${idBase}-panel`}`. */
  idBase: string
}) {
  const { t } = useTranslation()
  const roving = useRoving(MODES.length, 'vertical')

  return (
    <div
      role="tablist"
      aria-label={t('screen.guide.modes')}
      aria-orientation="vertical"
      tabIndex={-1}
      onKeyDown={roving.onKeyDown}
      className="flex flex-col rounded-sm border border-border-strong bg-well p-2"
    >
      {MODES.map((page, index) => {
        const selected = page === value
        const props = roving.itemProps(index)
        return (
          <button
            key={page}
            type="button"
            role="tab"
            {...props}
            id={`${idBase}-${page}`}
            aria-selected={selected}
            aria-controls={`${idBase}-panel`}
            tabIndex={selected ? 0 : -1}
            onFocus={() => {
              props.onFocus()
              onChange(page)
            }}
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
  )
}
