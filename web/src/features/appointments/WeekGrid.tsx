import type { CSSProperties } from 'react'
import { AlertTriangle } from 'lucide-react'
import { useI18n } from '../../i18n'
import { todayLocal } from '../../lib/dates'
import { treatColor } from '../../lib/treatColor'
import { localDateOf, minutesOfDay, minutesToTime } from './time'
import { apptStatusKey } from './labels'
import type { DayAppointment } from './api'

/** Seven days side by side. Within a day each chair has its own lane, so two
 *  chairs booked at the same hour sit next to each other instead of on top. */
export function WeekGrid({ days, appts, chairs, openMin, closeMin, slot, slotPx, selectedId, onOpen, onNew, onDay }: {
  days: string[]
  appts: DayAppointment[]
  chairs: { id: string; name: string }[]
  openMin: number; closeMin: number; slot: number; slotPx: number
  selectedId?: string
  onOpen: (a: DayAppointment) => void
  onNew: (date: string, time: string) => void
  onDay: (date: string) => void
}) {
  const { t, lang, time } = useI18n()
  const locale = lang === 'ar' ? 'ar-EG-u-nu-latn' : 'en-GB'
  const rows = Math.max(0, Math.ceil((closeMin - openMin) / slot))
  // Lanes only where bookings overlap: each one takes the first lane free at its start,
  // and a day is split into as many lanes as it needed at the busiest moment.
  const laneOf = new Map<string, number>()
  const lanesIn = new Map<string, number>()
  for (const d of days) {
    const ends: number[] = []
    for (const a of appts.filter((x) => localDateOf(x.starts_at) === d).sort((x, y) => x.starts_at.localeCompare(y.starts_at))) {
      const s = Date.parse(a.starts_at)
      let lane = ends.findIndex((e) => e <= s)
      if (lane === -1) { lane = ends.length; ends.push(0) }
      ends[lane] = Date.parse(a.ends_at)
      laneOf.set(a.id, lane)
    }
    lanesIn.set(d, Math.max(1, ends.length))
  }
  const chairName = (a: DayAppointment) => chairs.find((c) => c.id === a.chair_id)?.name ?? ''
  const today = todayLocal()
  const now = new Date()
  const nowMin = now.getHours() * 60 + now.getMinutes()

  const block = (a: DayAppointment): CSSProperties => {
    const start = Math.max(minutesOfDay(a.starts_at), openMin)
    const end = Math.min(minutesOfDay(a.ends_at) || closeMin, closeMin)
    const lane = laneOf.get(a.id) ?? 0
    const lanes = lanesIn.get(localDateOf(a.starts_at)) ?? 1
    return {
      top: ((start - openMin) / slot) * slotPx,
      height: Math.max(((end - start) / slot) * slotPx - 3, slotPx - 3),
      insetInlineStart: `calc(${(lane / lanes) * 100}% + 2px)`,
      width: `calc(${100 / lanes}% - 4px)`,
    }
  }

  return (
    <div className="cal week">
      <div className="cal-head">
        <span />
        {days.map((d) => {
          const dt = new Date(`${d}T12:00:00`)
          return (
            <button key={d} type="button" onClick={() => onDay(d)} className={`week-day ${d === today ? 'is-today' : ''}`}
              title={t('appt.openDay')}>
              <small>{new Intl.DateTimeFormat(locale, { weekday: 'short' }).format(dt)}</small>
              <b>{dt.getDate()}</b>
            </button>
          )
        })}
      </div>
      <div className="cal-body" style={{ height: rows * slotPx }}>
        <div className="cal-times">
          {Array.from({ length: rows }, (_, i) => openMin + i * slot).map((m) => (
            <span key={m} style={{ height: slotPx }} className={m % 60 === 0 ? 'is-hour' : ''}>{m % 60 === 0 ? time(m) : ''}</span>
          ))}
        </div>
        {days.map((d) => (
          <div key={d} className="cal-col">
            {Array.from({ length: rows }, (_, i) => openMin + i * slot).map((m) => (
              <button key={m} type="button" className={`cal-slot ${m % 60 === 0 ? 'is-hour' : ''}`} style={{ height: slotPx }}
                data-free={t('appt.freeShort')} aria-label={t('appt.bookAtDay', { time: time(m) })}
                onClick={() => onNew(d, minutesToTime(m))} />
            ))}
            {appts.filter((a) => localDateOf(a.starts_at) === d).map((a) => (
              <button key={a.id} type="button" onClick={() => onOpen(a)}
                className={`cal-appt appt-${a.status} ${a.id === selectedId ? 'is-selected' : ''}`}
                style={{ ...block(a), ...treatColor(a.planTitle ?? a.notes ?? a.patientName) }}
                title={`${a.patientName} · ${time(a.starts_at)} · ${chairName(a)}`}>
                <span className="cal-appt-line">
                  <strong>{a.patientName}</strong>
                  {a.alerts && <AlertTriangle className="cal-flag" aria-label={t('patients.alert')} />}
                </span>
                <span className="cal-appt-sub">{[time(a.starts_at), chairName(a)].filter(Boolean).join(' · ')}</span>
                <span className="cal-chip">{t(apptStatusKey(a.status))}</span>
              </button>
            ))}
            {d === today && nowMin >= openMin && nowMin <= closeMin && (
              <div className="cal-now" style={{ top: ((nowMin - openMin) / slot) * slotPx }} />
            )}
          </div>
        ))}
      </div>
    </div>
  )
}
