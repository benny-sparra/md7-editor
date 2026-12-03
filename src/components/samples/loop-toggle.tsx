/** The editor's Loop checkbox, and where its setting is remembered between visits. */
import { useTranslation } from 'react-i18next'

const LOOP_KEY = 'md7.slotEditor.loop'

export function readLoop(): boolean {
  try {
    return globalThis.localStorage?.getItem(LOOP_KEY) === 'true'
  } catch {
    return false
  }
}

export function writeLoop(value: boolean) {
  try {
    globalThis.localStorage?.setItem(LOOP_KEY, String(value))
  } catch {
    // A per-viewer convenience: without storage it is simply forgotten.
  }
}

export function LoopToggle({
  loop,
  onChange,
}: {
  loop: boolean
  onChange: (loop: boolean) => void
}) {
  const { t } = useTranslation()
  return (
    <label className="flex items-center gap-1.5 text-sm text-muted-foreground">
      <input
        type="checkbox"
        className="size-4 accent-accent"
        checked={loop}
        onChange={(event) => onChange(event.target.checked)}
      />
      {t('trim.loop')}
    </label>
  )
}
