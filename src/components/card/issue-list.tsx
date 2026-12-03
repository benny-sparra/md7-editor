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

type Fix = {
  label: 'removeTemp' | 'clearSlot' | 'resetTrim' | 'clearKey'
  run: () => void
  disabled?: boolean
}

/** Picks the one-click fix for an issue, if there is an obvious one. */
type FixFor = (issue: Issue) => Fix | null

/** Fixes for the card's own issues: only the leftover temp file, which is the card's alone. */
export function cardFixes(card: CardController): FixFor {
  return (issue) =>
    issue.code === 'manifest.tmp-present'
      ? {
          label: 'removeTemp',
          run: () => void card.actions.removeStaleTemp(),
          disabled: !card.state.writable,
        }
      : null
}

/** Fixes for the active Set's issues, which edit the Set. */
export function setFixes(set: SetController): FixFor {
  const { edit } = set.actions
  return (issue) => {
    const { slot } = issue
    const recorded =
      slot !== undefined &&
      slot >= SLOT_MIN &&
      slot <= SLOT_MAX &&
      set.state.info.slots.some((record) => record.slot === slot)
    switch (issue.code) {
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
}

/**
 * `issues` grouped by severity. The card's list offers only card fixes and the Set's only Set
 * fixes, so a fix always changes the list it sits in.
 */
export function IssueList({
  issues,
  fixFor,
  none,
  idBase = 'issues',
}: {
  issues: readonly Issue[]
  /** Prefix of the severity headings' ids, unique on the page. */
  idBase?: string
  fixFor: FixFor
  /** What to say when there are no issues. */
  none: string
}) {
  const { t } = useTranslation()
  const bySeverity = (severity: Severity) => issues.filter((issue) => issue.severity === severity)

  if (issues.length === 0) {
    return <p className="text-sm">{none}</p>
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
        const headingId = `${idBase}-${severity}`
        return (
          // A group, not a region: the Sets screen shows the Set's list and the card's together.
          <div key={severity} role="group" aria-labelledby={headingId}>
            <h3 id={headingId} className="mb-2 flex items-center gap-2 text-base">
              <Icon size={16} aria-hidden />
              {t(`card.issues.heading.${severity}`, { count: list.length })}
            </h3>
            <ul className="flex flex-col divide-y divide-border border border-border">
              {list.map((issue, index) => {
                const fix = fixFor(issue)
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
                        disabled={fix.disabled}
                      >
                        {t(`card.issues.fix.${fix.label}`, { slot: issue.slot })}
                      </Button>
                    )}
                  </li>
                )
              })}
            </ul>
          </div>
        )
      })}
    </div>
  )
}
