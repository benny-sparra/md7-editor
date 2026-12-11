/**
 * Fill the kit from tags (docs/plan/tagging.md §7): pick a layout and the tags to take samples
 * from, see what each key would get, shuffle if wanted, then fill. Keys whose role the source runs
 * out of stay as they are.
 */
import { Grid3x3, Shuffle } from 'lucide-react'
import { useEffect, useId, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'

import type { FillResult, FillSource, KitFill } from '@/hooks/use-kit-fill'
import {
  KIT_TEMPLATE_IDS,
  KIT_TEMPLATES,
  planKitFill,
  seededRandom,
  type KitTemplateId,
} from '@/lib/card/kit-templates'
import type { PlaceIssueCode } from '@/lib/card/model'
import type { DeviceErrorCode } from '@/lib/device/errors'
import { cn } from '@/lib/utils'
import { matchesQuery } from '@/lib/workspace/samples-shared'
import { countTags, facetTags } from '@/lib/workspace/tags'
import type { LibrarySample } from '@/lib/workspace/types'
import { errorMessage, kitKeyName } from '@/components/messages'
import { TagChips } from '@/components/samples/tag-chips'
import { Button, inputClass } from '@/components/ui/controls'
import { DiscIcon } from '@/components/ui/disc'
import { Dialog } from '@/components/ui/dialog'

export interface FilledReport {
  result: FillResult
  /** Keys left as they were, for want of a sample with their role. */
  left: number
  source: FillSource
}

export function KitFillDialog({
  fill,
  initialSource,
  onClose,
  onFilled,
}: {
  fill: KitFill
  /** The source of the last fill, to start from. */
  initialSource: FillSource
  onClose: () => void
  onFilled: (report: FilledReport) => void
}) {
  const { t } = useTranslation()
  const id = useId()
  const [all, setAll] = useState<LibrarySample[] | null>(null)
  const [loadError, setLoadError] = useState<DeviceErrorCode | null>(null)
  const [template, setTemplate] = useState<KitTemplateId>('general-midi')
  const [source, setSource] = useState<FillSource>(initialSource)
  // Null keeps the source's order; a number shuffles with that seed.
  const [seed, setSeed] = useState<number | null>(null)
  const [busy, setBusy] = useState(false)
  const [applyError, setApplyError] = useState<PlaceIssueCode | null>(null)

  const { candidates } = fill
  useEffect(() => {
    let live = true
    void candidates().then((listed) => {
      if (!live) return
      if (Array.isArray(listed)) setAll(listed)
      else setLoadError(listed.error)
    })
    return () => {
      live = false
    }
  }, [candidates])

  const query = useMemo(() => ({ tags: [...source.tags], notTags: [...source.notTags] }), [source])
  const sourced = useMemo(
    () => all?.filter((sample) => matchesQuery(sample, query)) ?? [],
    [all, query],
  )
  const plan = useMemo(
    () =>
      planKitFill(KIT_TEMPLATES[template], sourced, seed === null ? undefined : seededRandom(seed)),
    [seed, sourced, template],
  )
  const names = useMemo(() => new Map(sourced.map((sample) => [sample.id, sample.name])), [sourced])
  const anyRoles = all?.some((sample) => sample.role) ?? false
  const picked = plan.picks.filter((pick) => pick !== null).length
  const why = !anyRoles ? t('kitFill.noRoles') : picked === 0 ? t('kitFill.nothing') : null

  const apply = async () => {
    if (busy || why || !all) return
    setBusy(true)
    setApplyError(null)
    const result = await fill.apply(plan.picks, source.tags)
    setBusy(false)
    if (typeof result === 'string') {
      setApplyError(result)
      return
    }
    onFilled({ result, left: plan.missing.length, source })
  }

  return (
    <Dialog
      title={t('kitFill.title')}
      onClose={onClose}
      dismissible={!busy}
      className="w-[min(40rem,calc(100vw-1rem))]"
      footer={
        <div className="flex justify-end border-t border-border p-3">
          <Button
            variant="primary"
            icon={busy ? <DiscIcon turning muted /> : <Grid3x3 size={14} aria-hidden />}
            aria-disabled={why || !all ? true : undefined}
            aria-describedby={why ? `${id}-why` : undefined}
            className={cn((why || !all) && 'opacity-50')}
            onClick={() => void apply()}
          >
            {busy ? t('kitFill.filling') : t('kitFill.apply')}
          </Button>
          <span id={`${id}-why`} hidden>
            {why}
          </span>
        </div>
      }
    >
      <div className="flex flex-col gap-4 p-4 text-sm">
        {loadError && <p role="alert">{errorMessage(t, loadError)}</p>}
        {!all && !loadError && (
          <p role="status" className="text-muted-foreground">
            {t('kitFill.loading')}
          </p>
        )}
        {all && (
          <>
            <div className="flex flex-col gap-1">
              <label htmlFor={`${id}-template`} className="font-medium text-heading">
                {t('kitFill.template')}
              </label>
              <select
                id={`${id}-template`}
                aria-describedby={`${id}-template-hint`}
                className={cn(inputClass, 'self-start')}
                value={template}
                onChange={(event) => setTemplate(event.target.value as KitTemplateId)}
              >
                {KIT_TEMPLATE_IDS.map((each) => (
                  <option key={each} value={each}>
                    {t(`kitFill.templates.${each}`)}
                  </option>
                ))}
              </select>
              <p id={`${id}-template-hint`} className="text-xs text-muted-foreground">
                {t('kitFill.templateHint')}
              </p>
            </div>

            <fieldset className="flex flex-col gap-1">
              <legend className="mb-1 font-medium text-heading">{t('kitFill.source')}</legend>
              <TagChips
                tags={countTags(all)}
                facets={facetTags(all, query)}
                required={source.tags}
                excluded={source.notTags}
                onChange={(tags, notTags) => setSource({ tags, notTags })}
              />
              <p className="text-xs text-muted-foreground">
                {all.some((sample) => sample.tags.length > 0)
                  ? t('kitFill.sourceHint')
                  : t('kitFill.noTags')}
              </p>
            </fieldset>

            <section aria-labelledby={`${id}-plan`} className="flex flex-col gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <h3 id={`${id}-plan`} className="mr-auto font-medium text-heading">
                  {t('kitFill.plan')}
                </h3>
                <span role="status" className="text-xs text-muted-foreground">
                  {seed !== null && t('kitFill.shuffled')}
                </span>
                {seed !== null && (
                  <Button variant="quiet" className="px-1.5" onClick={() => setSeed(null)}>
                    {t('kitFill.inOrder')}
                  </Button>
                )}
                <Button
                  icon={<Shuffle size={14} aria-hidden />}
                  onClick={() => setSeed(Math.floor(Math.random() * 2 ** 32))}
                >
                  {t('kitFill.shuffle')}
                </Button>
              </div>
              {why && <p className="text-muted-foreground">{why}</p>}
              <ol className="grid grid-cols-[auto_auto_minmax(0,1fr)] gap-x-3 gap-y-0.5">
                {KIT_TEMPLATES[template].map((role, key) => {
                  const pick = plan.picks[key]
                  const roleName = t(`roles.${role}`)
                  return (
                    <li key={key} className="col-span-3 grid grid-cols-subgrid items-baseline">
                      <span className="font-mono text-xs text-muted-foreground">
                        {kitKeyName(key)}
                      </span>
                      <span className="text-muted-foreground">{roleName}</span>
                      <span
                        className={cn(
                          'truncate',
                          pick ? 'text-heading' : 'text-muted-foreground italic',
                        )}
                      >
                        {pick ? (names.get(pick) ?? pick) : t('kitFill.keep', { role: roleName })}
                      </span>
                    </li>
                  )
                })}
              </ol>
            </section>
            {applyError && (
              <p role="alert" className="text-error">
                {t('kitFill.notEnoughSlots')}
              </p>
            )}
          </>
        )}
      </div>
    </Dialog>
  )
}
