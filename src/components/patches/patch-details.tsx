/**
 * The chosen patch's editor, framed like a slot's edit area: tabs for its settings (Juno-106 and
 * DX7 only) and its tags, and a close button.
 */
import { X } from 'lucide-react'
import { useId, useRef, useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'

import type { TagCount } from '@/lib/workspace/tags'
import { IconButton } from '@/components/ui/icon-button'
import { ViewTabs } from '@/components/ui/view-tabs'
import { PatchTags } from './patch-tags'

export type DetailsTab = 'settings' | 'tags'

export function PatchDetails({
  name,
  settings,
  tags,
  knownTags,
  onTag,
  tab,
  onTab,
  onClose,
}: {
  name: string
  /** Its settings, or null for a patch that has none to change. */
  settings: ReactNode | null
  tags: readonly string[]
  /** Every tag on patches of its kind, to suggest. */
  knownTags: readonly TagCount[]
  onTag: (given: string, on: boolean) => Promise<number>
  tab: DetailsTab
  onTab: (tab: DetailsTab) => void
  onClose: () => void
}) {
  const { t } = useTranslation()
  const tabsId = useId()
  const headingId = useId()
  const panel = useRef<HTMLDivElement>(null)
  // The Tags tab is short; it keeps the height of the settings it was opened from.
  const [tagsFloor, setTagsFloor] = useState<number>()
  const tabs: DetailsTab[] = settings ? ['settings', 'tags'] : ['tags']
  return (
    <section aria-labelledby={headingId} className="flex flex-col">
      <header className="mb-3 flex items-center gap-4">
        <h3 id={headingId} className="sr-only">
          {t('patches.detailsOf', { name })}
        </h3>
        <ViewTabs
          label={t('patches.detailsTabs')}
          idBase={tabsId}
          value={tab}
          onChange={(next) => {
            if (next === 'tags' && tab !== 'tags') {
              setTagsFloor(panel.current?.offsetHeight || undefined)
            }
            onTab(next)
          }}
          items={tabs.map((id) => ({ id, label: t(`patches.tab.${id}`) }))}
        />
        <IconButton
          variant="quiet"
          size="icon"
          className="ml-auto"
          label={t('patches.closeDetailsOf', { name })}
          icon={<X size={16} aria-hidden />}
          onClick={onClose}
        />
      </header>
      <div
        ref={panel}
        role="tabpanel"
        id={`${tabsId}-${tab}-panel`}
        aria-labelledby={`${tabsId}-${tab}`}
        className="flex flex-col"
        style={tab === 'tags' && tagsFloor ? { minHeight: tagsFloor } : undefined}
      >
        {tab === 'settings' ? (
          settings
        ) : (
          <PatchTags name={name} tags={tags} known={knownTags} onTag={onTag} />
        )}
      </div>
    </section>
  )
}
