/** What a screen that edits the active Set shows while there is none. */
import { Layers } from 'lucide-react'
import { useTranslation } from 'react-i18next'

import { navigate, routeHref } from '@/components/shell/route'
import { Panel } from '@/components/ui/controls'

export function NeedsSet() {
  const { t } = useTranslation()
  return (
    <Panel>
      <p className="mb-3">{t('sets.needed')}</p>
      <a
        href={routeHref('home')}
        onClick={(event) => {
          if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey) return
          event.preventDefault()
          navigate('home')
        }}
        className="inline-flex items-center gap-2 rounded-sm button-secondary px-3 py-1.5 text-sm font-medium"
      >
        <Layers size={16} aria-hidden />
        {t('sets.goToSets')}
      </a>
    </Panel>
  )
}
