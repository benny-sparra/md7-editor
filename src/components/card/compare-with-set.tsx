/**
 * The open card compared with the active Set: "Up to date" or what applying would change, with
 * "Apply to card" and, for a card none of the user's Sets matches, "Import as new Set"
 * (docs/plan/sets-build.md §2). Import is the default when the card holds something else.
 */
import { CircleCheck, FolderInput, RefreshCw, Upload } from 'lucide-react'
import { useEffect, useId, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'

import type { CardController, SetPlan } from '@/hooks/use-card'
import type { SetController } from '@/hooks/use-set'
import { formatBytes } from '@/components/format'
import { Button, Panel } from '@/components/ui/controls'
import { DiscIcon } from '@/components/ui/disc'
import { ApplyDialog } from './apply-dialog'

const upToDate = (plan: SetPlan) =>
  plan.writes.length === 0 && plan.manifest === 'same' && plan.unresolved.length === 0

export function CompareWithSet({ card, set }: { card: CardController; set: SetController }) {
  const { t, i18n } = useTranslation()
  const id = useId()
  const { label, writable, busy, progress, matchedSetId, manifestText, entries } = card.state
  const record = set.state.status === 'ready' ? set.state.record : null
  // Bumped by "Compare again", to compare even when nothing seems to have changed.
  const [round, setRound] = useState(0)
  // What the comparison was made from: the Set as it stands and the card as last read.
  const key = record
    ? JSON.stringify([label, record.id, record.info, record.files, manifestText, entries, round])
    : null
  const [compared, setCompared] = useState<{ key: string; plan: SetPlan } | null>(null)
  const [applying, setApplying] = useState<SetPlan | null>(null)
  const [done, setDone] = useState<'applied' | 'imported' | null>(null)
  const [skipped, setSkipped] = useState(0)
  // The last comparison asked for, so a re-render doesn't ask again.
  const asked = useRef<string | null>(null)
  const { plan: makePlan } = card.actions

  // Compare again whenever the Set or the card changes, once the card is free. Not while the apply
  // dialog is open: it holds its own fresh plan, and a comparison would hold the card.
  useEffect(() => {
    if (!record || key === null || busy !== null || applying || asked.current === key) return
    asked.current = key
    // Kept even if the Set or card changed meanwhile: it's only shown while its key is current.
    void makePlan(record).then((plan) => {
      if (plan) setCompared({ key, plan })
    })
  }, [record, key, busy, applying, makePlan])

  const plan = compared?.key === key ? compared.plan : null
  const matched = record !== null && matchedSetId === record.id
  // A card with a manifest that none of the user's Sets wrote: importing it is the default.
  const preferImport = matchedSetId === null && manifestText !== null
  const size = (bytes: number) => formatBytes(t, bytes, i18n.language)

  const openApply = async () => {
    setDone(null)
    if (!record || !(await set.actions.flush())) return
    const fresh = await card.actions.plan(record)
    if (fresh) setApplying(fresh)
  }

  const apply = async (options: { removeUnused: boolean }) => {
    if (!applying) return
    const ok = await card.actions.apply(applying, options)
    setApplying(null)
    if (ok) setDone('applied')
  }

  const importSet = async () => {
    setDone(null)
    await set.actions.flush()
    const imported = await card.actions.importAsSet()
    if (imported) {
      setDone('imported')
      setSkipped(imported.issues.length)
    }
  }

  const applyButton = (
    <Button
      variant={preferImport ? 'secondary' : 'primary'}
      icon={busy === 'applying' ? <DiscIcon turning /> : <Upload size={16} aria-hidden />}
      // Waits for the comparison, which holds the card while it reads it.
      disabled={!plan || !writable || busy !== null}
      aria-describedby={!writable ? `${id}-read-only` : undefined}
      onClick={() => void openApply()}
    >
      {t('card.apply.button')}
    </Button>
  )
  const importButton = matchedSetId === null && (
    <Button
      variant={preferImport || !record ? 'primary' : 'secondary'}
      icon={busy === 'importing' ? <DiscIcon turning /> : <FolderInput size={16} aria-hidden />}
      disabled={busy !== null}
      onClick={() => void importSet()}
    >
      {busy === 'importing' ? t('card.importSet.importing') : t('card.importSet.button')}
    </Button>
  )

  return (
    <Panel title={t('card.compare.title')} labelledBy="compare-heading">
      <div className="flex flex-col gap-3 text-sm">
        {done && (
          <p role="status" className="flex items-center gap-2 text-heading">
            <CircleCheck size={16} aria-hidden className="shrink-0 text-glow" />
            {done === 'applied'
              ? t('card.apply.done', { set: record?.name ?? '' })
              : t('card.importSet.done')}
            {done === 'imported' &&
              skipped > 0 &&
              ` ${t('card.importSet.skipped', { count: skipped })}`}
          </p>
        )}
        {!record ? (
          <p>{t('card.compare.noSet')}</p>
        ) : (
          <>
            <p>
              <span className="text-muted-foreground">{t('card.compare.set')}: </span>
              <span className="text-heading">{record.name}</span>
            </p>
            {!plan ? (
              <p role="status" className="text-muted-foreground">
                {t('card.compare.checking')}
              </p>
            ) : upToDate(plan) ? (
              <p className="flex items-center gap-2 text-heading">
                <CircleCheck size={16} aria-hidden className="shrink-0 text-glow" />
                {t('card.compare.upToDate')}
              </p>
            ) : (
              <ul className="list-inside list-disc">
                {!matched && preferImport && <li>{t('card.compare.notMatched')}</li>}
                <li>
                  {plan.writes.length > 0
                    ? t('card.compare.writes', {
                        count: plan.writes.length,
                        size: size(plan.writes.reduce((sum, write) => sum + write.bytes, 0)),
                      })
                    : t('card.compare.noWrites')}
                </li>
                {plan.manifest === 'changed' && <li>{t('card.compare.manifestChanged')}</li>}
                {plan.removable.length > 0 && (
                  <li>{t('card.compare.removable', { count: plan.removable.length })}</li>
                )}
              </ul>
            )}
          </>
        )}
        <div className="flex flex-wrap items-center gap-2">
          {preferImport || !record ? (
            <>
              {importButton}
              {record && applyButton}
            </>
          ) : (
            <>
              {applyButton}
              {importButton}
            </>
          )}
          {record && (
            <Button
              variant="quiet"
              icon={<RefreshCw size={14} aria-hidden />}
              disabled={busy !== null}
              onClick={() => {
                setRound(round + 1)
                void card.actions.rescan()
              }}
            >
              {t('card.compare.again')}
            </Button>
          )}
        </div>
        {!writable && record && (
          <p id={`${id}-read-only`} className="text-muted-foreground">
            {t('card.apply.readOnly')}
          </p>
        )}
      </div>
      {applying && record && label && (
        <ApplyDialog
          plan={applying}
          setName={record.name}
          cardLabel={label}
          applying={busy === 'applying'}
          held={busy !== null && busy !== 'applying'}
          progress={progress}
          onApply={(options) => void apply(options)}
          onCancel={() => setApplying(null)}
        />
      )}
    </Panel>
  )
}
