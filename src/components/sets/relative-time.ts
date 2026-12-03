/** When something happened, as people say it: "Just now", "5 minutes ago", "Yesterday", "3 Dec". */
import { useTranslation } from 'react-i18next'

const MINUTE = 60_000
const HOUR = 60 * MINUTE
const DAY = 24 * HOUR

export function useRelativeTime() {
  const { t, i18n } = useTranslation()
  return (at: number, now = Date.now()) => {
    const ago = now - at
    if (ago < MINUTE) return t('sets.justNow')
    const words = new Intl.RelativeTimeFormat(i18n.language, { numeric: 'auto' })
    const said =
      ago < HOUR
        ? words.format(-Math.floor(ago / MINUTE), 'minute')
        : ago < DAY
          ? words.format(-Math.floor(ago / HOUR), 'hour')
          : ago < 7 * DAY
            ? words.format(-Math.floor(ago / DAY), 'day')
            : new Intl.DateTimeFormat(i18n.language, {
                day: 'numeric',
                month: 'short',
                year:
                  new Date(at).getFullYear() === new Date(now).getFullYear()
                    ? undefined
                    : 'numeric',
              }).format(at)
    // "yesterday" opens the cell, so it starts with a capital like the other entries.
    return said.charAt(0).toLocaleUpperCase(i18n.language) + said.slice(1)
  }
}
