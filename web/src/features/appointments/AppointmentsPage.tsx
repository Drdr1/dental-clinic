import { useEffect, useRef, useState, type CSSProperties, type PointerEvent as RPointerEvent } from 'react'
import { useSearchParams } from 'react-router'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useMember } from '../auth/AuthProvider'
import { useI18n } from '../../i18n'
import { ErrorNote } from '../../components/ErrorNote'
import { Skeleton } from '../../components/Skeleton'
import { Link } from 'react-router'
import { supabase } from '../../lib/supabase'
import type { PickedPatient } from '../../components/PatientPicker'
import { Modal } from '../../components/Modal'
import { todayLocal } from '../../lib/dates'
import { getClinicCalendar, getClinicDoctors, getDay, getMonthCounts, getRange, saveAppointment, type DayAppointment } from './api'
import { MiniMonth } from './MiniMonth'
import { WeekGrid } from './WeekGrid'
import { AppointmentDialog } from './AppointmentDialog'
import { AppointmentDetails } from './AppointmentDetails'
import { localToIso, minutesOfDay, minutesToTime, shiftDate, timeToMinutes } from './time'
import { apptStatusKey } from './labels'
import { AlertTriangle, Calendar as CalendarIcon, ChevronLeft, ChevronRight, Plus } from 'lucide-react'
import { TREAT_LEGEND, treatColor } from '../../lib/treatColor'

const APPT_CLS: Record<string, string> = {
  in_session: 'text-teal-800 font-semibold', arrived: 'text-amber-700 font-semibold', booked: 'text-slate-500',
  done: 'text-emerald-700 font-medium', no_show: 'text-red-600', cancelled: 'text-slate-400',
}
function initialsOf(name: string) {
  const parts = name.replace(/^(د\.|dr\.?)\s*/i, '').trim().split(/\s+/)
  return (parts[0]?.[0] ?? '') + (parts[1]?.[0] ?? '')
}

/** Booked online and not yet confirmed by reception: the slot is held, but nobody has called the patient yet. */
const awaiting = (a: DayAppointment) => a.source === 'online' && !a.confirmed_at && a.status === 'booked'


type Open =
  | { kind: 'new'; time?: string; chairId?: string; patient?: PickedPatient; planId?: string }
  | { kind: 'details'; appt: DayAppointment }
  | { kind: 'edit'; appt: DayAppointment }
  | null

export function AppointmentsPage() {
  const member = useMember()
  const { clinicId } = member
  const { t, lang, time } = useI18n()
  const [params, setParams] = useSearchParams()
  const date = params.get('date') ?? todayLocal()
  const setDate = (d: string) => setParams(d === todayLocal() ? {} : { date: d })
  // ?new=1 from the top bar's "موعد جديد" opens the form straight away.
  useEffect(() => {
    if (!params.get('new')) return
    setOpen({ kind: 'new' })
    const next = new URLSearchParams(params); next.delete('new'); setParams(next, { replace: true })
  }, [params, setParams])
  const [open, setOpen] = useState<Open>(null)
  const [view, setView] = useState<'day' | 'week' | 'list'>(() => (typeof window !== 'undefined' && window.innerWidth >= 1024 ? 'day' : 'list'))
  // Wide screens keep the month and the chosen appointment in a rail beside the grid;
  // narrower ones open the appointment in a window as before.
  const [wide, setWide] = useState(() => typeof window !== 'undefined' && window.matchMedia('(min-width: 1280px)').matches)
  useEffect(() => {
    const mq = window.matchMedia('(min-width: 1280px)')
    const on = () => setWide(mq.matches)
    mq.addEventListener('change', on)
    return () => mq.removeEventListener('change', on)
  }, [])
  const [now, setNow] = useState(() => new Date())
  // Dragging an appointment to another slot. The browser's own drag-and-drop
  // refuses to start on a <button> in some builds, so this is done with plain
  // pointer events: press, move, release. Nothing is saved on release — a slip
  // of the mouse must not silently move a patient's appointment.
  const [dragging, setDragging] = useState<DayAppointment | null>(null)
  const [hover, setHover] = useState<string | null>(null)
  // Set while a real drag happens, so the mouse-up does not also open details.
  const dragged = useRef(false)
  const [move, setMove] = useState<{ appt: DayAppointment; chairId: string; startMin: number } | null>(null)
  const qc = useQueryClient()

  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 60_000)
    return () => clearInterval(id)
  }, [])

  const calendar = useQuery({ queryKey: ['calendar', clinicId], queryFn: () => getClinicCalendar(clinicId) })
  // Doctors only ever see their own appointments; the owner picks.
  const isDoctorRole = member.role === 'doctor'
  const [filterDoctor, setFilterDoctor] = useState(params.get('doctor') ?? '')
  const doctorFilter = isDoctorRole ? member.userId : (filterDoctor || null)
  const doctors = useQuery({
    queryKey: ['clinic-doctors', clinicId], queryFn: () => getClinicDoctors(clinicId), enabled: !isDoctorRole,
  })
  // The whole clinic's day is loaded even when one doctor is shown: the grid
  // still has to show which chairs are taken, or a move lands on a hidden booking.
  const day = useQuery({
    queryKey: ['day', clinicId, date, null],
    queryFn: () => getDay(clinicId, date, null),
    refetchInterval: 60_000,
  })
  const shownDay = day.data && (doctorFilter ? day.data.filter((a) => a.doctor_id === doctorFilter) : day.data)

  // The week holding the picked day, Saturday first.
  const weekStart = shiftDate(date, -((new Date(`${date}T12:00:00`).getDay() + 1) % 7))
  const weekDays = Array.from({ length: 7 }, (_, i) => shiftDate(weekStart, i))
  const week = useQuery({
    queryKey: ['week', clinicId, weekStart, doctorFilter],
    queryFn: () => getRange(clinicId, weekDays[0], weekDays[6], doctorFilter),
    enabled: view === 'week',
    refetchInterval: 60_000,
  })
  const [monthView, setMonthView] = useState(() => ({ y: Number(date.slice(0, 4)), m: Number(date.slice(5, 7)) - 1 }))
  useEffect(() => { setMonthView({ y: Number(date.slice(0, 4)), m: Number(date.slice(5, 7)) - 1 }) }, [date])
  const monthCounts = useQuery({
    queryKey: ['month-counts', clinicId, monthView.y, monthView.m, doctorFilter],
    queryFn: () => getMonthCounts(clinicId, monthView.y, monthView.m, doctorFilter),
    enabled: view !== 'list',
  })
  const isShown = (a: DayAppointment) => !doctorFilter || a.doctor_id === doctorFilter

  // Accepted plans with work left and nothing booked: the side list reception books from.
  const unscheduled = useQuery({
    queryKey: ['unscheduled', clinicId],
    queryFn: async () => {
      const { data, error } = await supabase.from('unscheduled_treatment').select('*').eq('clinic_id', clinicId).order('accepted_at').limit(8)
      if (error) throw error
      return data
    },
  })
  const doctorName = new Map((doctors.data ?? []).map((d) => [d.user_id, d.display_name]))

  const applyMove = useMutation({
    mutationFn: async () => {
      const m = move!
      const durationMs = Date.parse(m.appt.ends_at) - Date.parse(m.appt.starts_at)
      const startsAt = localToIso(date, minutesToTime(m.startMin))
      await saveAppointment({
        clinicId, patientId: m.appt.patient_id, chairId: m.chairId,
        doctorId: m.appt.doctor_id, planId: m.appt.treatment_plan_id,
        startsAt, endsAt: new Date(Date.parse(startsAt) + durationMs).toISOString(),
        notes: m.appt.notes ?? '',
      }, m.appt.id)
    },
    onSuccess: () => { setMove(null); qc.invalidateQueries({ queryKey: ['day'] }) },
  })

  /** Press, move, release. The slot under the cursor is found by hit-testing,
   *  which is why the appointment blocks stop taking pointer events mid-drag. */
  function startDrag(appt: DayAppointment, down: RPointerEvent<HTMLButtonElement>) {
    const el = down.currentTarget
    const fromX = down.clientX, fromY = down.clientY
    let started = false
    let target: { chairId: string; startMin: number } | null = null
    dragged.current = false

    const slotAt = (x: number, y: number) => {
      const hit = document.elementFromPoint(x, y)?.closest<HTMLElement>('.cal-slot')
      if (!hit?.dataset.chair || !hit.dataset.min) return null
      return { chairId: hit.dataset.chair, startMin: Number(hit.dataset.min) }
    }

    const onMove = (e: PointerEvent) => {
      // A few pixels of slack: a click must not become a drag.
      if (!started && Math.hypot(e.clientX - fromX, e.clientY - fromY) < 5) return
      if (!started) { started = true; dragged.current = true; setDragging(appt) }
      target = slotAt(e.clientX, e.clientY)
      setHover(target ? `${target.chairId}:${target.startMin}` : null)
    }

    const onUp = () => {
      el.releasePointerCapture?.(down.pointerId)
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
      window.removeEventListener('pointercancel', onUp)
      setDragging(null)
      setHover(null)
      if (started && target) {
        const unchanged = appt.chair_id === target.chairId && minutesOfDay(appt.starts_at) === target.startMin
        if (!unchanged) setMove({ appt, chairId: target.chairId, startMin: target.startMin })
      }
      // Let the click that follows the release pass through untouched.
      setTimeout(() => { dragged.current = false }, 0)
    }

    el.setPointerCapture?.(down.pointerId)
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
    window.addEventListener('pointercancel', onUp)
  }

  const heading = new Intl.DateTimeFormat(lang === 'ar' ? 'ar-EG-u-nu-latn' : 'en-EG', {
    weekday: 'long', day: 'numeric', month: 'long', year: 'numeric',
  }).format(new Date(`${date}T12:00:00`))

  const fmtShort = new Intl.DateTimeFormat(lang === 'ar' ? 'ar-EG-u-nu-latn' : 'en-EG', { day: 'numeric', month: 'long' })
  const weekHeading = `${fmtShort.format(new Date(`${weekDays[0]}T12:00:00`))} – ${fmtShort.format(new Date(`${weekDays[6]}T12:00:00`))}`
  const selected = open?.kind === 'details' ? open.appt : null
  const docked = wide && view !== 'list'
  const error = calendar.error ?? day.error ?? week.error
  const hours = calendar.data?.hours
  const allChairs = calendar.data?.chairs ?? []
  // Columns: the working chairs, plus any switched-off chair that still has appointments this day.
  const chairs = allChairs.filter((c) => c.active || day.data?.some((a) => a.chair_id === c.id))
  const openMin = hours ? timeToMinutes(hours.opens_at) : 0
  const closeMin = hours ? timeToMinutes(hours.closes_at) : 0
  const slot = hours?.slot_minutes ?? 15
  // About 112px an hour whatever the slot length, so a 30-minute visit has room for two lines.
  const SLOT_PX = Math.max(36, Math.round((160 * slot) / 60))
  const rows = Math.max(0, Math.ceil((closeMin - openMin) / slot))
  const nowMin = now.getHours() * 60 + now.getMinutes()
  const onToday = date === todayLocal()
  const showNow = onToday && nowMin >= openMin && nowMin <= closeMin

  const block = (a: DayAppointment): CSSProperties => {
    const start = Math.max(minutesOfDay(a.starts_at), openMin)
    const end = Math.min(minutesOfDay(a.ends_at) || closeMin, closeMin)
    return {
      top: ((start - openMin) / slot) * SLOT_PX,
      height: Math.max(((end - start) / slot) * SLOT_PX - 3, SLOT_PX - 3),
    }
  }

  // Free slots across the working chairs: every slot not covered by a live booking.

  const rail = (
    <>
          <NowCard appts={shownDay ?? []} doctorName={doctorName} chairs={chairs} onOpen={(a) => setOpen({ kind: 'details', appt: a })} />
          {(unscheduled.data?.length ?? 0) > 0 && (
            <section className="panel">
              <h2>{t('appt.needsBooking')}</h2>
              <ul className="work-list">
                {unscheduled.data!.map((u) => (
                  <li key={u.treatment_plan_id}>
                    <div>
                      <Link to={`/patients/${u.patient_id}`} className="row-link">{u.full_name}</Link>
                      <p className="muted">{u.title}{u.remaining_items ? ` · ${t('appt.itemsLeft', { n: u.remaining_items })}` : ''}</p>
                    </div>
                    <button className="btn btn-small" onClick={() => setOpen({
                      kind: 'new',
                      patient: { id: u.patient_id ?? '', full_name: u.full_name ?? '', phone: u.phone ?? '', medical_alerts: null },
                      planId: u.treatment_plan_id ?? undefined,
                    })}>{t('appt.book')}</button>
                  </li>
                ))}
              </ul>
            </section>
          )}
    </>
  )

  return (
    <section className="page calendar-page">
      <div className="tw space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h1 className="text-[28px] font-bold leading-tight text-[#142a3c]">{t('nav.calendar')}</h1>
          <button type="button" onClick={() => setOpen({ kind: 'new' })}
            className="inline-flex min-h-[44px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg bg-[#115bab] px-[15px] text-[13px] font-bold text-white hover:bg-[#0d4a8c]">
            <Plus className="h-4 w-4" strokeWidth={2.4} /><span>{t('appt.new')}</span>
          </button>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" aria-label={t('appt.prevDay')} title={t('appt.prevDay')} onClick={() => setDate(shiftDate(date, view === 'week' ? -7 : -1))}
              className="grid h-11 w-9 place-items-center rounded-lg border border-[#dce6ed] bg-white text-[#142a3c] hover:border-[#7ea7cd]"><ChevronRight className="h-4 w-4 ltr:rotate-180" /></button>
            <label className="relative">
              <span className="pointer-events-none block min-h-[44px] px-2 py-2.5 text-[14px] font-bold text-[#142a3c]">{view === 'week' ? weekHeading : heading}</span>
              <input type="date" value={date} aria-label={t('appt.date')} onChange={(e) => e.target.value && setDate(e.target.value)}
                className="absolute inset-0 cursor-pointer opacity-0" />
            </label>
            <button type="button" aria-label={t('appt.nextDay')} title={t('appt.nextDay')} onClick={() => setDate(shiftDate(date, view === 'week' ? 7 : 1))}
              className="grid h-11 w-9 place-items-center rounded-lg border border-[#dce6ed] bg-white text-[#142a3c] hover:border-[#7ea7cd]"><ChevronLeft className="h-4 w-4 ltr:rotate-180" /></button>
            {!onToday && (
              <button type="button" onClick={() => setDate(todayLocal())}
                className="min-h-[44px] rounded-lg px-2 text-[13px] font-bold text-[#115bab] hover:underline">{t('appt.today')}</button>
            )}
          </div>
          <div className="flex items-center gap-2" role="tablist">
            {(['day', 'week', 'list'] as const).map((v) => (
              <button key={v} type="button" role="tab" aria-selected={view === v} onClick={() => setView(v)}
                className={`min-h-[44px] whitespace-nowrap rounded-lg border px-[15px] text-[13px] font-bold transition-colors ${
                  view === v ? 'border-[#115bab] bg-[#115bab] text-white' : 'border-[#dce6ed] bg-white text-[#142a3c] hover:border-[#7ea7cd]'}`}>
                {t(v === 'day' ? 'appt.viewDay' : v === 'week' ? 'appt.viewWeek' : 'appt.viewList')}
              </button>
            ))}
          </div>
        </div>
      </div>

      {error && <ErrorNote error={error} onRetry={() => { calendar.refetch(); day.refetch() }} />}
      {(calendar.isPending || day.isPending) && <Skeleton rows={6} variant="list" />}

      {hours && day.data && (
        <div className={`cal-layout ${view !== 'list' ? 'is-rooms' : ''} ${docked ? 'has-rail' : ''}`}>
        {docked && (
          <aside className="cal-rail">
            <MiniMonth date={date} onPick={setDate} counts={monthCounts.data} onMonth={(y, m) => setMonthView({ y, m })} />
            {selected && (
              <AppointmentDetails key={selected.id} appointment={selected} docked slot={slot}
                onClose={() => setOpen(null)} onEdit={() => setOpen({ kind: 'edit', appt: selected })} />
            )}
            {rail}
          </aside>
        )}
        <div className="cal-main">
          {view === 'day' && shownDay!.length === 0 && <p className="muted">{t('appt.emptyDay')}</p>}
          {view === 'list' ? (
            <div className="tw rounded-xl border border-slate-200/90 bg-white shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
              <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4">
                <div className="flex items-center gap-2 text-[15px] font-extrabold text-slate-900">
                  <CalendarIcon className="h-4 w-4 text-teal-700" />
                  <span>{heading}</span>
                </div>
                <span className="text-xs tabular-nums text-slate-500">{t('appt.count', { n: shownDay!.length })}</span>
              </div>
              {shownDay!.length === 0 ? (
                <div className="p-10 text-center text-xs text-slate-500">{t('appt.emptyDay')}</div>
              ) : (
                <div className="divide-y divide-slate-100">
                  {shownDay!.map((a) => {
                    const doc = (a.doctor_id && doctorName.get(a.doctor_id)) || ''
                    const chair = chairs.find((c) => c.id === a.chair_id)?.name ?? ''
                    const wait = awaiting(a)
                    const stCls = wait ? 'text-amber-700 font-semibold' : APPT_CLS[a.status] ?? 'text-slate-500'
                    return (
                      <div key={a.id} className="flex flex-wrap items-center justify-between gap-4 px-5 py-4 text-xs transition-colors hover:bg-slate-50/70">
                        <button type="button" onClick={() => setOpen({ kind: 'details', appt: a })} className="flex min-w-0 items-center gap-4 text-start">
                          <span className="w-20 shrink-0 whitespace-nowrap text-sm font-semibold tabular-nums text-slate-900">{time(a.starts_at)}</span>
                          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-slate-200 bg-teal-50 text-[11px] font-semibold text-teal-800">
                            {initialsOf(doc || a.patientName)}
                          </span>
                          <span className="min-w-0">
                            <span className="block text-[13px] font-semibold text-slate-900 hover:text-teal-700">
                              {a.patientName}
                              {a.alerts && <span className="ms-2 text-[11px] font-medium text-red-600">! {a.alerts}</span>}
                            </span>
                            <span className="mt-0.5 block truncate text-slate-500">
                              {[doc, chair, a.planTitle ?? a.notes].filter(Boolean).join(' · ')}
                            </span>
                          </span>
                        </button>
                        <div className="flex items-center gap-3">
                          <span className={`text-[11px] ${stCls}`}>{wait ? t('book.awaiting') : t(apptStatusKey(a.status))}</span>
                          <Link to={`/patients/${a.patient_id}`}
                            className="whitespace-nowrap rounded-lg border border-slate-200 px-3 py-1.5 font-medium text-slate-700 hover:border-teal-300 hover:text-teal-800">
                            {t('patients.openFile')}
                          </Link>
                        </div>
                      </div>
                    )
                  })}
                </div>
              )}
            </div>
          ) : (
          <div className="cal-card">
            {!isDoctorRole && (doctors.data?.length ?? 0) > 1 && (
              <label>
                <span>{t('doc.doctor')}</span>
                <select value={filterDoctor} onChange={(e) => setFilterDoctor(e.target.value)}>
                  <option value="">{t('appt.allDoctors')}</option>
                  {doctors.data!.map((d) => <option key={d.user_id} value={d.user_id}>{d.display_name}</option>)}
                </select>
              </label>
            )}
            <div className="cal-legend">
              {TREAT_LEGEND.map((l) => (
                <span key={l.kind} style={treatColor(l.sample)}><i />{t(`treat.${l.kind}`)}</span>
              ))}
            </div>
          {view === 'week' ? (
            week.data ? (
              <WeekGrid days={weekDays} appts={week.data} chairs={chairs} openMin={openMin} closeMin={closeMin}
                slot={slot} slotPx={Math.max(28, Math.round((96 * slot) / 60))} selectedId={selected?.id}
                onOpen={(a) => setOpen({ kind: 'details', appt: a })}
                onNew={(d, tm) => { setDate(d); setOpen({ kind: 'new', time: tm }) }}
                onDay={(d) => { setDate(d); setView('day') }} />
            ) : <Skeleton rows={6} variant="list" />
          ) : (
          <div className="cal" style={{ '--chairs': chairs.length } as CSSProperties}>
            <div className="cal-head">
              <span />
              {chairs.map((c) => {
                const docs = [...new Set(day.data!.filter((a) => a.chair_id === c.id && a.doctor_id).map((a) => doctorName.get(a.doctor_id!)).filter(Boolean))]
                return <span key={c.id}><b>{c.name}{!c.active && <small> · {t('appt.chairOff')}</small>}</b>{docs.length > 0 && <small>{docs.join('، ')}</small>}</span>
              })}
            </div>
            <div className={`cal-body ${dragging ? 'is-dragging' : ''}`} style={{ height: rows * SLOT_PX }}>
              <div className="cal-times">
                {Array.from({ length: rows }, (_, i) => openMin + i * slot).map((m) => (
                  <span key={m} style={{ height: SLOT_PX }} className={m % 60 === 0 ? 'is-hour' : ''}>
                    {m % 60 === 0 ? time(m) : ''}
                  </span>
                ))}
              </div>
              {chairs.map((c) => (
                <div key={c.id} className="cal-col">
                  {Array.from({ length: rows }, (_, i) => openMin + i * slot).map((m) => (
                    <button key={m} type="button"
                      className={`cal-slot ${m % 60 === 0 ? 'is-hour' : ''} ${hover === `${c.id}:${m}` ? 'is-drop' : ''}`}
                      style={{ height: SLOT_PX }}
                      data-chair={c.id} data-min={m} data-free={t('appt.freeShort')}
                      aria-label={t('appt.bookAt', { time: time(m), chair: c.name })}
                      onClick={() => setOpen({ kind: 'new', time: minutesToTime(m), chairId: c.id })} />
                  ))}
                  {day.data!.filter((a) => a.chair_id === c.id && !isShown(a)).map((a) => (
                    <div key={a.id} className="cal-appt is-other" style={block(a)} aria-label={t('appt.chairTaken')}>
                      <span className="cal-appt-sub">{t('appt.chairTaken')} · {time(a.starts_at)}</span>
                    </div>
                  ))}
                  {day.data!.filter((a) => a.chair_id === c.id && isShown(a)).map((a) => (
                    <button key={a.id} type="button"
                      className={`cal-appt appt-${a.status} ${awaiting(a) ? 'is-awaiting' : ''} ${a.status === 'booked' ? 'is-movable' : ''} ${dragging?.id === a.id ? 'is-dragging' : ''} ${selected?.id === a.id ? 'is-selected' : ''}`}
                      style={{ ...block(a), ...treatColor(a.planTitle ?? a.notes ?? a.patientName) }}
                      onPointerDown={(e: RPointerEvent<HTMLButtonElement>) => {
                        // Only a live booking can be moved, and only with a mouse:
                        // on a touch screen a press has to stay a tap and a scroll.
                        if (a.status !== 'booked' || e.pointerType === 'touch' || e.button !== 0) return
                        startDrag(a, e)
                      }}
                      onClick={() => { if (!dragged.current) setOpen({ kind: 'details', appt: a }) }}>
                      <span className="cal-appt-line">
                        <strong>{a.patientName}</strong>
                        {a.alerts && <AlertTriangle className="cal-flag" aria-label={t('patients.alert')} />}
                                              </span>
                      <span className="cal-appt-sub">{[a.planTitle ?? a.notes, time(a.starts_at)].filter(Boolean).join(' · ')}</span>
                      <span className="cal-chip">{awaiting(a) ? t('book.awaiting') : t(apptStatusKey(a.status))}</span>
                    </button>
                  ))}
                  {showNow && <div className="cal-now" style={{ top: ((nowMin - openMin) / slot) * SLOT_PX }} />}
                </div>
              ))}
            </div>
          </div>
          )}
          </div>
          )}
        </div>
        {!docked && <aside className="cal-aside">{rail}</aside>}
        </div>
      )}

      {move && (
        <Modal title={t('appt.moveTitle')} onClose={() => setMove(null)}>
          <>
            <p>{t('appt.moveFrom', {
              patient: move.appt.patientName,
              from: time(move.appt.starts_at),
              chairFrom: chairs.find((c) => c.id === move.appt.chair_id)?.name ?? '',
            })}</p>
            <p><strong>{t('appt.moveTo', {
              to: time(move.startMin),
              chairTo: chairs.find((c) => c.id === move.chairId)?.name ?? '',
            })}</strong></p>
            {applyMove.isError && <ErrorNote error={applyMove.error} />}
            <div className="dialog-actions">
              <button className="btn btn-primary" disabled={applyMove.isPending}
                onClick={() => applyMove.mutate()}>
                {applyMove.isPending ? t('common.saving') : t('appt.moveConfirm')}
              </button>
              <button className="btn" onClick={() => setMove(null)}>{t('common.cancel')}</button>
            </div>
          </>
        </Modal>
      )}

      {open?.kind === 'new' && (
        <AppointmentDialog onClose={() => setOpen(null)} initial={{ date, time: open.time, chairId: open.chairId, patient: open.patient, planId: open.planId }} />
      )}
      {open?.kind === 'details' && !docked && (
        <AppointmentDetails appointment={open.appt} onClose={() => setOpen(null)}
          onEdit={() => setOpen({ kind: 'edit', appt: open.appt })} />
      )}
      {open?.kind === 'edit' && <AppointmentDialog appointment={open.appt} onClose={() => setOpen(null)} />}
    </section>
  )
}

/** The appointment in the chair now, or the one who just walked in, with its next step. */
function NowCard({ appts, doctorName, chairs, onOpen }: {
  appts: DayAppointment[]; doctorName: Map<string, string>; chairs: { id: string; name: string }[]
  onOpen: (a: DayAppointment) => void
}) {
  const { t, time } = useI18n()
  const a = appts.find((x) => x.status === 'in_session') ?? appts.find((x) => x.status === 'arrived')
  if (!a) return null
  const who = [a.doctor_id && doctorName.get(a.doctor_id), chairs.find((c) => c.id === a.chair_id)?.name].filter(Boolean).join(' · ')
  return (
    <section className="panel now-card">
      <div className="panel-head">
        <h2>{a.patientName}</h2>
        <span className={`badge appt-badge appt-${a.status}`}>{t(apptStatusKey(a.status))}</span>
      </div>
      {a.alerts && <p className="alert-strip">{a.alerts}</p>}
      <dl className="facts">
        <div><dt>{t('appt.col.plan')}</dt><dd>{a.planTitle ?? '—'}</dd></div>
        <div><dt>{t('appt.col.time')}</dt><dd>{time(a.starts_at)} – {time(a.ends_at)}</dd></div>
        {who && <div><dt>{t('doc.doctor')}</dt><dd>{who}</dd></div>}
      </dl>
      <div className="two-btns">
        <Link to={`/patients/${a.patient_id}`} className="btn">{t('appt.openFile')}</Link>
        <button className="btn btn-ink" onClick={() => onOpen(a)}>{t('appt.nextStep')}</button>
      </div>
    </section>
  )
}
