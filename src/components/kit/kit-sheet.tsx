/**
 * The printable kit sheet (docs/plan/unblocked-work.md §10): what each kit key plays and every user
 * patch, with its tuning and trim, to keep beside the MD-7, whose screen shows one key at a time.
 * It renders into `<body>` and shows only in print, where `index.css` hides the app beside it, so
 * printing from the Kit screen, by its button or the browser's own Print, gives the sheet.
 */
import { useId } from 'react'
import { createPortal } from 'react-dom'
import { useTranslation } from 'react-i18next'

import { baseName } from '@/lib/card/card-store'
import { LIMITS, type LoadInfo } from '@/lib/card/types'
import { kitSheet, type SheetSlot } from '@/lib/sets/kit-sheet'
import { formatNumber, formatRate, formatSeconds } from '@/components/format'
import { kitKeyName } from '@/components/messages'

interface KitSheetProps {
  /** The Set's name, for the title. */
  name: string
  info: LoadInfo
}

const cell = 'border-b border-paper-rule px-1.5 py-1 align-top'
/** Short values: tuning, trim, length, format and keys stay on one line. */
const short = `${cell} whitespace-nowrap`
const head = 'border-b-2 border-paper-ink px-1.5 py-1 text-left align-bottom font-semibold'

export function KitSheet({ name, info }: KitSheetProps) {
  const { t, i18n } = useTranslation()
  const titleId = useId()
  const keysId = useId()
  const patchesId = useId()
  const locale = i18n.language
  const sheet = kitSheet(info)

  const signed = new Intl.NumberFormat(locale, { signDisplay: 'exceptZero' })
  const tuning = ({ semitones, cents }: SheetSlot) => {
    if (semitones === 0 && cents === 0) return t('kitSheet.untuned')
    return [
      semitones !== 0 && t('kitSheet.semitones', { value: signed.format(semitones) }),
      cents !== 0 && t('kitSheet.cents', { value: signed.format(cents) }),
    ]
      .filter(Boolean)
      .join(' ')
  }
  const trimText = ({ trim, record }: SheetSlot) => {
    if (!trim.trimmed) return t('kitSheet.whole')
    const rate = record.sample_rate_hz
    const at = (frame: number) => formatNumber(rate > 0 ? frame / rate : 0, locale, 2)
    return t('kitSheet.trimRange', { start: at(trim.start), end: at(trim.end) })
  }
  const lengthText = ({ trim: { start, end }, record }: SheetSlot) =>
    formatSeconds(t, end - start, record.sample_rate_hz, locale)
  const shownName = (entry: SheetSlot) =>
    baseName(entry.record.file).slice(0, LIMITS.nameDisplayChars)

  const sheetNode = (
    <section
      data-print-sheet
      aria-labelledby={titleId}
      className="hidden bg-paper font-sans text-[9pt] leading-snug text-paper-ink print:block"
    >
      <header className="mb-4">
        <h1 id={titleId} className="text-[16pt] text-paper-ink">
          {t('kitSheet.title', { name })}
        </h1>
        <p className="text-paper-ink-muted">
          {t('kitSheet.printed', {
            date: new Intl.DateTimeFormat(locale, { dateStyle: 'long' }).format(new Date()),
            app: t('meta.title'),
          })}
        </p>
        <p className="text-paper-ink-muted">{t('kitSheet.legend')}</p>
      </header>

      <h2 id={keysId} className="mb-1 text-[12pt] text-paper-ink">
        {t('kitSheet.keys')}
      </h2>
      <table aria-labelledby={keysId} className="mb-5 w-full border-collapse">
        <thead>
          <tr>
            <th scope="col" className={head}>
              {t('kitSheet.col.key')}
            </th>
            <th scope="col" className={head}>
              {t('kitSheet.col.slot')}
            </th>
            <th scope="col" className={head}>
              {t('kitSheet.col.name')}
            </th>
            <th scope="col" className={head}>
              {t('kitSheet.col.tuning')}
            </th>
            <th scope="col" className={head}>
              {t('kitSheet.col.trim')}
            </th>
            <th scope="col" className={head}>
              {t('kitSheet.col.length')}
            </th>
          </tr>
        </thead>
        <tbody>
          {sheet.keys.map(({ key, slot, entry }) => (
            <tr key={key} className="break-inside-avoid">
              <th scope="row" className={`${cell} text-left font-semibold`}>
                {kitKeyName(key)}
              </th>
              <td className={`${cell} font-mono`}>{slot ?? ''}</td>
              {entry ? (
                <>
                  <td className={cell}>{shownName(entry)}</td>
                  <td className={short}>{tuning(entry)}</td>
                  <td className={short}>{trimText(entry)}</td>
                  <td className={short}>{lengthText(entry)}</td>
                </>
              ) : (
                <td colSpan={4} className={`${cell} text-paper-ink-muted`}>
                  {slot === null ? t('kit.empty') : t('kit.missing', { slot })}
                </td>
              )}
            </tr>
          ))}
        </tbody>
      </table>

      <h2 id={patchesId} className="mb-1 text-[12pt] text-paper-ink">
        {t('kitSheet.patches')}
      </h2>
      {sheet.slots.length === 0 ? (
        <p className="text-paper-ink-muted">{t('kitSheet.noPatches')}</p>
      ) : (
        <table aria-labelledby={patchesId} className="w-full border-collapse">
          <thead>
            <tr>
              <th scope="col" className={head}>
                {t('kitSheet.col.slot')}
              </th>
              <th scope="col" className={head}>
                {t('kitSheet.col.name')}
              </th>
              <th scope="col" className={head}>
                {t('kitSheet.col.keys')}
              </th>
              <th scope="col" className={head}>
                {t('kitSheet.col.tuning')}
              </th>
              <th scope="col" className={head}>
                {t('kitSheet.col.trim')}
              </th>
              <th scope="col" className={head}>
                {t('kitSheet.col.length')}
              </th>
              <th scope="col" className={head}>
                {t('kitSheet.col.format')}
              </th>
            </tr>
          </thead>
          <tbody>
            {sheet.slots.map((entry) => (
              <tr key={entry.record.slot} className="break-inside-avoid">
                <th scope="row" className={`${cell} text-left font-mono font-semibold`}>
                  {entry.record.slot}
                </th>
                <td className={cell}>
                  {shownName(entry)}
                  <span className="block font-mono text-[8pt] break-all text-paper-ink-muted">
                    {entry.record.file}
                  </span>
                </td>
                <td className={cell}>
                  {entry.keys.length > 0
                    ? entry.keys.map(kitKeyName).join(', ')
                    : t('kitSheet.noKeys')}
                </td>
                <td className={short}>{tuning(entry)}</td>
                <td className={short}>{trimText(entry)}</td>
                <td className={short}>{lengthText(entry)}</td>
                <td className={short}>
                  {formatRate(t, entry.record.sample_rate_hz, entry.record.channels, locale)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  )

  return createPortal(sheetNode, document.body)
}
