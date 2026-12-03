/** Validation findings grouped by severity, with a quick fix where one is safe (spec §4.2). */
import { CircleAlert, Info, TriangleAlert, Wrench } from 'lucide-react'
import { useTranslation } from 'react-i18next'

import type { CardController } from '@/hooks/use-card'
import type { SetController } from '@/hooks/use-set'
import { clearKitKey, clearSlot, setTrim } from '@/lib/card/model'
import { SLOT_MAX, SLOT_MIN, type Issue, type Severity } from '@/lib/card/types'
import { Badge, Button } from '@/components/ui/controls'
import { issueMessage } from '@/components/messages'

const SEVERITIES: Severity[] = ['error', 'warning', 'info']

const ICONS = { error: CircleAlert, warning: TriangleAlert, info: Info } as const

type Fix = { label: 'removeTemp' | 'clearSlot' | 'resetTrim' | 'clearKey'; run: () => void }

/** A one-click fix for `issue`, when there is an obvious one. */
// SET4: the issues are the card's, but slot and kit fixes now edit the active Set.
function fixFor(issue: Issue, card: CardController, set: SetController): Fix | null {
  const { removeStaleTemp } = card.actions
  const { edit } = set.actions
  const { slot } = issue
  const recorded =
    slot !== undefined &&
    slot >= SLOT_MIN &&
    slot <= SLOT_MAX &&
    set.state.info.slots.some((record) => record.slot === slot)
  switch (issue.code) {
    case 'manifest.tmp-present':
      return { label: 'removeTemp', run: () => void removeStaleTemp() }
    case 'slot.file-missing':
      return recorded
        ? { label: 'clearSlot', run: () => edit((info) => clearSlot(info, slot)) }
        : null
    case 'trim.start-after-end':
    case 'trim.end-past-frames':
      return recorded
        ? { label: 'resetTrim', run: () => edit((info) => setTrim(info, slot, 0, 0)) }
        : null
    case 'kit.unknown-slot': {
      const key = issue.data?.key
      return typeof key === 'number'
        ? { label: 'clearKey', run: () => edit((info) => clearKitKey(info, key)) }
        : null
    }
    default:
      return null
  }
}

export function IssueList({ card, set }: { card: CardController; set: SetController }) {
  const { t } = useTranslation()
  const { issues } = card.state
  const bySeverity = (severity: Severity) => issues.filter((issue) => issue.severity === severity)

  if (issues.length === 0) {
    return <p className="text-sm">{t('card.issues.none')}</p>
  }

  return (
    <div className="flex flex-col gap-4">
      <ul aria-label={t('card.issues.summary')} className="flex flex-wrap gap-2">
        {SEVERITIES.map((severity) => (
          <li key={severity}>
            <Badge tone={severity}>
              {t(`card.issues.count.${severity}`, { count: bySeverity(severity).length })}
            </Badge>
          </li>
        ))}
      </ul>
      {SEVERITIES.map((severity) => {
        const list = bySeverity(severity)
        if (list.length === 0) return null
        const Icon = ICONS[severity]
        const headingId = `issues-${severity}`
        return (
          <section key={severity} aria-labelledby={headingId}>
            <h3 id={headingId} className="mb-2 flex items-center gap-2 text-base">
              <Icon size={16} aria-hidden />
              {t(`card.issues.heading.${severity}`, { count: list.length })}
            </h3>
            <ul className="flex flex-col divide-y divide-border border border-border">
              {list.map((issue, index) => {
                const fix = fixFor(issue, card, set)
                return (
                  <li
                    key={`${issue.code}-${issue.slot ?? ''}-${issue.path ?? ''}-${index}`}
                    className="flex flex-wrap items-start justify-between gap-2 bg-background px-3 py-2 text-sm"
                  >
                    <div className="min-w-0">
                      <p className="text-heading">{issueMessage(t, issue)}</p>
                      <p className="text-xs text-muted-foreground">
                        {issue.slot !== undefined && (
                          <span className="mr-3">
                            {t('card.issues.slot', { slot: issue.slot })}
                          </span>
                        )}
                        {issue.path && <span className="font-mono break-all">{issue.path}</span>}
                      </p>
                    </div>
                    {fix && (
                      <Button
                        icon={<Wrench size={14} aria-hidden />}
                        onClick={fix.run}
                        disabled={!card.state.writable && fix.label === 'removeTemp'}
                      >
                        {t(`card.issues.fix.${fix.label}`, { slot: issue.slot })}
                      </Button>
                    )}
                  </li>
                )
              })}
            </ul>
          </section>
        )
      })}
    </div>
  )
}
