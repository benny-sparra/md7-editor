/** What the controls do on the page the MD-7 is showing. */
import { useId } from 'react'
import { useTranslation } from 'react-i18next'

import type { ScreenPage } from '@/lib/screen/page'

const CONTROLS = ['keys', 'm0', 'm1', 'aux1', 'aux2', 'aux3', 'fn'] as const
type Control = (typeof CONTROLS)[number]

export function ScreenHelp({ page }: { page: ScreenPage }) {
  const { t } = useTranslation()
  const headingId = useId()
  // Each page lists only the controls it uses; Fn opens the mode menu unless a page says otherwise.
  const controls: Partial<Record<Control, string>> =
    page === 'unknown' ? {} : t(`screen.page.${page}.controls`, { returnObjects: true })
  const rows = CONTROLS.flatMap((control) => {
    const text = controls[control] ?? (control === 'fn' ? t('screen.fnDefault') : undefined)
    return text ? [{ control, text }] : []
  })

  return (
    <section aria-labelledby={headingId} className="flex flex-col gap-2">
      <h3 id={headingId} className="text-base text-heading">
        {t(`screen.page.${page}.title`)}
      </h3>
      <p className="text-sm text-foreground">{t(`screen.page.${page}.summary`)}</p>
      {rows.length > 0 && (
        <>
          <h4 className="text-xs tracking-wide text-muted-foreground uppercase">
            {t('screen.helpHeading')}
          </h4>
          <dl className="grid grid-cols-[minmax(0,auto)_1fr] gap-x-4 gap-y-1.5 text-sm">
            {rows.map(({ control, text }) => (
              <div key={control} className="contents">
                <dt className="font-medium whitespace-nowrap text-heading">
                  {t(`screen.control.${control}`)}
                </dt>
                <dd className="text-foreground">{text}</dd>
              </div>
            ))}
          </dl>
        </>
      )}
      <p className="text-xs text-muted-foreground">{t('screen.helpCaveat')}</p>
    </section>
  )
}
