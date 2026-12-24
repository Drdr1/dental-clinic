import { useState } from 'react'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { useI18n } from '../../i18n'
import { toIsoDate, todayLocal } from '../../lib/dates'

/** Saturday-first month grid: one click to any day. A dot marks days with bookings. */
export function MiniMonth({ date, onPick, counts, onMonth }: {
  date: string
  onPick: (d: string) => void
  counts?: Map<string, number>
  onMonth?: (year: number, month: number) => void
}) {
  const { lang, t } = useI18n()
  const [y0, m0] = date.split('-').map(Number)
  const [view, setView] = useState({ y: y0, m: m0 - 1 })
  // Follow the page when its date moves to another month (arrows, "today").
  const [seen, setSeen] = useState(date)
  if (seen !== date) {
    setSeen(date)
    if (y0 !== view.y || m0 - 1 !== view.m) setView({ y: y0, m: m0 - 1 })
  }
  const go = (delta: number) => {
    const d = new Date(view.y, view.m + delta, 1)
    setView({ y: d.getFullYear(), m: d.getMonth() })
    onMonth?.(d.getFullYear(), d.getMonth())
  }

  const locale = lang === 'ar' ? 'ar-EG-u-nu-latn' : 'en-GB'
  const title = new Intl.DateTimeFormat(locale, { month: 'long', year: 'numeric' }).format(new Date(view.y, view.m, 1))
  // Saturday is the first day of the clinic's week (JS: 6).
  const lead = (new Date(view.y, view.m, 1).getDay() + 1) % 7
  const daysIn = new Date(view.y, view.m + 1, 0).getDate()
  const cells: (string | null)[] = [
    ...Array.from({ length: lead }, () => null),
    ...Array.from({ length: daysIn }, (_, i) => toIsoDate(new Date(view.y, view.m, i + 1))),
  ]
  const weekdays = Array.from({ length: 7 }, (_, i) =>
    new Intl.DateTimeFormat(locale, { weekday: 'narrow' }).format(new Date(2026, 11, 26 + i))) // 26 Dec 2026 is a Saturday
  const today = todayLocal()

  return (
    <section className="mini-month" aria-label={t('appt.pickDay')}>
      <div className="mini-month-head">
        <b>{title}</b>
        <span>
          <button type="button" onClick={() => go(-1)} aria-label={t('appt.prevMonth')}><ChevronRight className="h-4 w-4 ltr:rotate-180" /></button>
          <button type="button" onClick={() => go(1)} aria-label={t('appt.nextMonth')}><ChevronLeft className="h-4 w-4 ltr:rotate-180" /></button>
        </span>
      </div>
      <div className="mini-month-grid">
        {weekdays.map((w, i) => <span key={i} className="mini-month-wd">{w}</span>)}
        {cells.map((d, i) => d === null ? <span key={`x${i}`} /> : (
          <button key={d} type="button" onClick={() => onPick(d)}
            className={`${d === date ? 'is-picked' : ''} ${d === today ? 'is-today' : ''}`}
            aria-pressed={d === date}>
            {Number(d.slice(8))}
            {(counts?.get(d) ?? 0) > 0 && <i aria-label={t('appt.count', { n: counts!.get(d)! })} />}
          </button>
        ))}
      </div>
    </section>
  )
}
