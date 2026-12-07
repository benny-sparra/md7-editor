/**
 * The Library's role and facet filters (docs/plan/tagging.md §5–6), and the picked sample's role:
 * a select of roles with how many samples each would leave, a row of facet toggles, and a select
 * to set one sample's role with a button for the role its name suggests.
 */
import { Check, Sparkles } from 'lucide-react'
import { useId } from 'react'
import { useTranslation } from 'react-i18next'

import { useRovingFocus } from '@/hooks/use-roving-focus'
import { cn } from '@/lib/utils'
import { suggestSampleRole } from '@/lib/workspace/roles'
import { withFacet } from '@/lib/workspace/tags'
import {
  SAMPLE_FACETS,
  SAMPLE_ROLES,
  type LibrarySample,
  type SampleFacet,
  type SampleRole,
} from '@/lib/workspace/types'
import { Button, inputClass } from '@/components/ui/controls'

const isRole = (value: string): value is SampleRole =>
  (SAMPLE_ROLES as readonly string[]).includes(value)

/** Filters the Library by role, or to samples with none. */
export function RoleFilter({
  value,
  counts,
  onChange,
}: {
  value: SampleRole | 'none' | undefined
  /** How many samples each choice would leave (`countRoles`). */
  counts: Readonly<Record<SampleRole | 'none', number>>
  onChange: (role: SampleRole | 'none' | undefined) => void
}) {
  const { t } = useTranslation()
  return (
    <select
      aria-label={t('library.roleFilter')}
      className={cn(inputClass, 'max-w-44')}
      value={value ?? ''}
      onChange={(event) => {
        const next = event.target.value
        onChange(next === 'none' ? 'none' : isRole(next) ? next : undefined)
      }}
    >
      <option value="">{t('library.anyRole')}</option>
      <option value="none">
        {t('library.roleOption', { role: t('library.noRole'), count: counts.none })}
      </option>
      {SAMPLE_ROLES.map((role) => (
        <option key={role} value={role}>
          {t('library.roleOption', { role: t(`roles.${role}`), count: counts[role] })}
        </option>
      ))}
    </select>
  )
}

/**
 * The facet toggles: one tab stop, moved along with the arrow keys, Home and End. Turning on a
 * facet turns its partner off (one-shot and loop, mono and stereo). A toggle that would leave
 * nothing is dashed but stays.
 */
export function FacetChips({
  value,
  counts,
  onChange,
}: {
  value: readonly SampleFacet[]
  counts: Readonly<Record<SampleFacet, number>>
  onChange: (facets: SampleFacet[]) => void
}) {
  const { t } = useTranslation()
  const hintId = useId()
  const roving = useRovingFocus(SAMPLE_FACETS.length)
  return (
    <div
      role="group"
      aria-label={t('library.facets.label')}
      aria-describedby={hintId}
      className="flex flex-wrap gap-1"
    >
      <span id={hintId} hidden>
        {t('library.facets.hint')}
      </span>
      {SAMPLE_FACETS.map((facet, index) => {
        const on = value.includes(facet)
        const count = counts[facet]
        return (
          <button
            key={facet}
            type="button"
            aria-pressed={on}
            aria-label={t('library.facets.option', {
              facet: t(`library.facets.${facet}`),
              samples: t('library.chips.samples', { count }),
            })}
            onClick={() =>
              onChange(on ? value.filter((each) => each !== facet) : withFacet(value, facet))
            }
            {...roving.item(index)}
            className={cn(
              'inline-flex items-center gap-1 rounded-sm border px-2 py-0.5 text-xs transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-glow',
              on && 'border-accent bg-accent text-on-accent',
              !on &&
                (count === 0
                  ? 'border-dashed border-field-edge bg-background text-muted-foreground hover:bg-raised'
                  : 'border-field-edge bg-background text-foreground hover:bg-raised'),
            )}
          >
            {on && <Check size={12} aria-hidden />}
            {t(`library.facets.${facet}`)}
            <span aria-hidden className={cn(!on && 'text-muted-foreground')}>
              {count}
            </span>
          </button>
        )
      })}
    </div>
  )
}

/** The picked sample's role: a select, and the role its name suggests while it has none. */
export function SampleRolePicker({
  sample,
  onChange,
}: {
  sample: LibrarySample
  onChange: (role: SampleRole | null) => void
}) {
  const { t } = useTranslation()
  const suggestion = suggestSampleRole(sample)
  return (
    <span className="flex flex-wrap items-center gap-2">
      <select
        aria-label={t('library.roleOf', { name: sample.name })}
        className={inputClass}
        value={sample.role ?? ''}
        onChange={(event) => {
          const next = event.target.value
          onChange(isRole(next) ? next : null)
        }}
      >
        <option value="">{t('library.noRole')}</option>
        {SAMPLE_ROLES.map((role) => (
          <option key={role} value={role}>
            {t(`roles.${role}`)}
          </option>
        ))}
      </select>
      {suggestion && (
        <Button
          variant="quiet"
          className="px-1.5"
          icon={<Sparkles size={14} aria-hidden />}
          aria-label={t('library.useSuggestionLabel', {
            name: sample.name,
            role: t(`roles.${suggestion}`),
          })}
          onClick={() => onChange(suggestion)}
        >
          {t('library.useSuggestion', { role: t(`roles.${suggestion}`) })}
        </Button>
      )}
    </span>
  )
}
