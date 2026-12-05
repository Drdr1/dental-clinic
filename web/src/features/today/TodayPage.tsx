import { useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { AlertTriangle, ArrowRight, CheckCircle2, CreditCard, MessageSquare, Plus, UserCheck } from 'lucide-react'
import { FollowUpCard, ReviewCell } from '../reviews/ReviewBits'
import { getReviewsFor } from '../reviews/api'
import { useMember } from '../auth/AuthProvider'
import { useI18n } from '../../i18n'
import { ErrorNote } from '../../components/ErrorNote'
import { Skeleton } from '../../components/Skeleton'
import { PendingBookings } from '../booking/PendingBookings'
import { templates, waMessage } from '../../lib/whatsapp'
import { getClinicCalendar, getClinicDoctors, setAppointmentStatus, type DayAppointment } from '../appointments/api'
import { getToday } from './api'

const AGENDA_ORDER = ['overdue', 'in_grace', 'due', 'upcoming']
const minutes = (iso: string) => { const d = new Date(iso); return d.getHours() * 60 + d.getMinutes() }
const hhmm = (m: number) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`
const toMin = (t: string | null | undefined, fallback: number) => {
  if (!t) return fallback
  const [h, m] = t.split(':').map(Number)
  return h * 60 + (m || 0)
}
const num = (n: number | null | undefined) => (n ?? 0).toLocaleString('en-US')

function initialsOf(name: string) {
  const parts = name.replace(/^(د\.|dr\.?)\s*/i, '').trim().split(/\s+/)
  return (parts[0]?.[0] ?? '') + (parts[1]?.[0] ?? '')
}

/** A doctor or patient as a small round badge with initials (we keep no photos). */
function Avatar({ name }: { name: string }) {
  return (
    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-slate-200 bg-teal-50 text-[11px] font-semibold text-teal-800">
      {initialsOf(name)}
    </span>
  )
}

const CARD = 'rounded-[14px] border border-slate-200 bg-white'

export function TodayPage() {
  const member = useMember()
  const { clinicId, clinicName, role } = member
  const seesMoney = role !== 'doctor'
  const { t, lang, date, time } = useI18n()
  const navigate = useNavigate()
  const qc = useQueryClient()
  const q = useQuery({ queryKey: ['today', clinicId], queryFn: () => getToday(clinicId), refetchInterval: 60_000 })
  const calendar = useQuery({ queryKey: ['calendar', clinicId], queryFn: () => getClinicCalendar(clinicId) })
  const doctors = useQuery({ queryKey: ['clinic-doctors', clinicId], queryFn: () => getClinicDoctors(clinicId) })
  const doneIds = (q.data?.appointments ?? []).filter((a) => a.status === 'done').map((a) => a.id)
  const reviews = useQuery({
    queryKey: ['reviews-today', clinicId, doneIds.join(',')], queryFn: () => getReviewsFor(clinicId, doneIds),
    enabled: member.reviewsEnabled && doneIds.length > 0,
  })
  const reviewOf = new Map((reviews.data ?? []).map((r) => [r.appointment_id, r]))
  const move = useMutation({
    mutationFn: (a: { id: string; to: 'arrived' | 'in_session' | 'done' }) => setAppointmentStatus(a.id, a.to),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['today'] }); qc.invalidateQueries({ queryKey: ['day'] }); qc.invalidateQueries({ queryKey: ['nav-counts'] })
    },
  })
  const [followUpTab, setFollowUpTab] = useState<'installments' | 'recalls'>(role === 'doctor' ? 'recalls' : 'installments')
  const [now, setNow] = useState(() => new Date())
  useEffect(() => { const id = setInterval(() => setNow(new Date()), 60_000); return () => clearInterval(id) }, [])

  if (q.isPending) return <section className="page"><Skeleton variant="cards" rows={4} /><Skeleton rows={4} /></section>
  if (q.isError) return <section className="page"><ErrorNote error={q.error} onRetry={() => q.refetch()} /></section>

  const { agenda, recall, labs, unscheduled, planTitles, appointments, lowStock, collectedToday, week } = q.data
  const doctorName = new Map((doctors.data ?? []).map((d) => [d.user_id, d.display_name]))
  const chairs = (calendar.data?.chairs ?? []).filter((c) => c.active || appointments.some((a) => a.chair_id === c.id))
  const chairName = new Map((calendar.data?.chairs ?? []).map((c) => [c.id, c.name]))
  const isMine = (a: DayAppointment) => role !== 'doctor' || a.doctor_id === member.userId

  const todayAppointments = appointments.filter((a) => a.status !== 'cancelled' && a.status !== 'no_show' && isMine(a))
  const doneCount = todayAppointments.filter((a) => a.status === 'done').length
  const hereCount = todayAppointments.filter((a) => a.status === 'arrived' || a.status === 'in_session').length
  const leftCount = todayAppointments.filter((a) => a.status === 'booked').length

  const yesterday = week.length > 1 ? week[week.length - 2].total : 0
  const diffYesterday = collectedToday - yesterday
  const weekData = week.map((d, i) => (i === week.length - 1 ? { ...d, total: collectedToday } : d))
  const sevenDaySum = weekData.reduce((s, d) => s + d.total, 0)
  const maxWeek = Math.max(1, ...weekData.map((d) => d.total))

  const openInstallments = [...agenda].sort(
    (a, b) => AGENDA_ORDER.indexOf(a.status ?? '') - AGENDA_ORDER.indexOf(b.status ?? '') || (a.due_date ?? '').localeCompare(b.due_date ?? ''),
  )
  const overdueRows = agenda.filter((a) => a.status === 'overdue')
  const overdueAmount = overdueRows.reduce((s, r) => s + (r.remaining ?? 0), 0)
  const overduePatientCount = new Set(overdueRows.map((r) => r.patient_id)).size
  const oldestOverdueDays = Math.max(0, ...overdueRows.map((r) => r.days_overdue ?? 0))

  // "د. محمد درديري" greets as "د. محمد", not just "د.".
  const nameParts = (member.displayName || '').trim().split(/\s+/)
  const isTitle = /^(د\.?|دكتور|دكتورة|dr\.?)$/i.test(nameParts[0] ?? '')
  const firstName = (isTitle ? nameParts.slice(0, 2) : nameParts.slice(0, 1)).join(' ')
  const nowMin = now.getHours() * 60 + now.getMinutes()
  const clock = time(now.toISOString())

  const statusMeta: Record<string, { label: string; cls: string }> = {
    in_session: { label: t('today.st.inSession'), cls: 'text-teal-800 font-semibold' },
    arrived: { label: t('today.st.arrived'), cls: 'text-amber-700 font-semibold' },
    booked: { label: t('today.st.booked'), cls: 'text-slate-500' },
    done: { label: t('today.st.done'), cls: 'text-emerald-700 font-medium' },
    no_show: { label: t('today.st.noShow'), cls: 'text-red-600' },
    cancelled: { label: t('today.st.cancelled'), cls: 'text-slate-400' },
    awaiting: { label: t('book.awaiting'), cls: 'text-amber-700 font-semibold' },
  }
  const isAwaiting = (a: DayAppointment) => a.source === 'online' && !a.confirmed_at && a.status === 'booked'

  // Who is in a chair or waiting now: in session first, then arrived.
  const activeQueue = [
    ...todayAppointments.filter((a) => a.status === 'in_session'),
    ...todayAppointments.filter((a) => a.status === 'arrived'),
  ]
  const freeChairs = chairs.filter((ch) => !todayAppointments.some((a) => a.chair_id === ch.id && (a.status === 'in_session' || a.status === 'arrived')))

  // One column per doctor: the doctors booked today (a doctor sees only their own).
  const bookedDoctors = [...new Set(todayAppointments.map((a) => a.doctor_id).filter((d): d is string => !!d))]
  const visibleDoctors = role === 'doctor'
    ? [member.userId]
    : bookedDoctors.length ? bookedDoctors : (doctors.data ?? []).map((d) => d.user_id)
  const opens = toMin(calendar.data?.hours?.opens_at, 16 * 60)
  const closes = toMin(calendar.data?.hours?.closes_at, 23 * 60)
  const step = calendar.data?.hours?.slot_minutes || 30
  const openSlotFor = (doctorId: string) => {
    const taken = new Set(todayAppointments.filter((a) => a.doctor_id === doctorId).map((a) => minutes(a.starts_at)))
    for (let m = Math.max(opens, Math.ceil(nowMin / step) * step); m < closes; m += step) if (!taken.has(m)) return hhmm(m)
    return null
  }

  const pay = (patientId: string) => navigate(`/patients/${patientId}?tab=account`)
  const book = () => navigate('/appointments?new=1')

  return (
    <div className="page space-y-6">
      {/* Header */}
      <div className="tw flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs font-medium text-slate-500">
            {t('today.subtitle', { date: date(now.toISOString()), n: todayAppointments.length, left: leftCount })}
          </p>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight text-slate-900">
            {t(now.getHours() < 14 ? 'today.greetMorning' : 'today.greetEvening', { name: firstName })}
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {labs.length > 0 && (
            <Link to="/labs"
              className="inline-flex shrink-0 items-center gap-2 whitespace-nowrap rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 shadow-[0_1px_2px_rgba(15,23,42,0.03)] transition-colors hover:border-amber-300 hover:text-amber-900">
              <AlertTriangle className="h-3.5 w-3.5 text-amber-600" />
              <span className="tabular-nums">{t('today.chipLabsHead', { n: labs.length })}</span>
              <ArrowRight className="h-3.5 w-3.5 text-slate-400 rtl:rotate-180" />
            </Link>
          )}
          {lowStock.length > 0 && (
            <Link to="/materials"
              className="inline-flex shrink-0 items-center gap-2 whitespace-nowrap rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 shadow-[0_1px_2px_rgba(15,23,42,0.03)] transition-colors hover:border-red-300 hover:text-red-700">
              <span className="font-mono font-semibold tabular-nums text-red-600">{lowStock.length}</span>
              <span>{t('today.chipLow')}</span>
            </Link>
          )}
        </div>
      </div>

      {/* KPI strip */}
      <div className="tw grid grid-cols-2 gap-3.5 lg:grid-cols-4">
        <div className={`p-[18px] sm:px-5 ${CARD}`}>
          <div className="text-[13px] font-semibold text-slate-500">{t('today.kpiAppointments')}</div>
          <div className="mt-2 text-[26px] font-extrabold tracking-[-0.02em] tabular-nums text-slate-900">{todayAppointments.length}</div>
          <p className="mt-1.5 text-[12.5px] font-semibold tabular-nums text-slate-500">{t('today.kpiAppointmentsSub', { done: doneCount, here: hereCount, left: leftCount })}</p>
        </div>

        {seesMoney ? (
          <Link to="/cash" className={`block p-[18px] text-start transition-colors hover:border-teal-200 sm:px-5 ${CARD}`}>
            <div className="text-[13px] font-semibold text-slate-500">{t('today.kpiCollected')}</div>
            <div className="mt-2 flex items-baseline gap-1.5">
              <span className="text-[26px] font-extrabold tracking-[-0.02em] tabular-nums text-slate-900">{num(collectedToday)}</span>
              <span className="text-[13px] font-semibold text-slate-400">{t('common.egp')}</span>
            </div>
            <p className="mt-1.5 text-[12.5px] font-semibold tabular-nums text-slate-500">
              {t('today.vsYesterday', { n: `${diffYesterday >= 0 ? '+' : ''}${num(diffYesterday)}` })}
            </p>
          </Link>
        ) : (
          <div className={`p-[18px] sm:px-5 ${CARD}`}>
            <div className="text-[13px] font-semibold text-slate-500">{t('today.kpiHere')}</div>
            <div className="mt-2 text-[26px] font-extrabold tracking-[-0.02em] tabular-nums text-slate-900">{hereCount}</div>
            <p className="mt-1.5 text-[12.5px] font-semibold text-slate-500">{t('today.kpiHereSub')}</p>
          </div>
        )}

        {seesMoney ? (
          <div className={`p-[18px] sm:px-5 ${CARD}`}>
            <div className="text-[13px] font-semibold text-slate-500">{t('today.kpiOverdue')}</div>
            <div className={`mt-2 flex items-baseline gap-1.5 text-[26px] font-extrabold tracking-[-0.02em] tabular-nums ${overdueAmount > 0 ? 'text-red-600' : 'text-emerald-700'}`}>
              <span>{num(overdueAmount)}</span>
              <span className="text-xs opacity-75">{t('common.egp')}</span>
            </div>
            <p className="mt-1.5 text-[12.5px] font-semibold tabular-nums text-slate-500">
              {overdueRows.length > 0
                ? t('today.overdueSub', { n: overduePatientCount, days: oldestOverdueDays })
                : t('today.overdueNone')}
            </p>
          </div>
        ) : (
          <div className={`p-[18px] sm:px-5 ${CARD}`}>
            <div className="text-[13px] font-semibold text-slate-500">{t('today.kpiUnscheduled')}</div>
            <div className="mt-2 text-[26px] font-extrabold tracking-[-0.02em] tabular-nums text-slate-900">{unscheduled.length}</div>
            <p className="mt-1.5 text-[12.5px] font-semibold text-slate-500">{t('today.kpiUnscheduledSub')}</p>
          </div>
        )}

        <Link to={labs.length ? '/labs' : '/materials'} className={`block p-[18px] text-start transition-colors hover:border-teal-200 sm:px-5 ${CARD}`}>
          <div className="text-[13px] font-semibold text-slate-500">{t('today.kpiLabsStock')}</div>
          <div className="mt-2 text-[26px] font-extrabold tracking-[-0.02em] tabular-nums text-slate-900">{labs.length + lowStock.length}</div>
          <p className="mt-1.5 truncate text-[12.5px] font-semibold tabular-nums text-slate-500">{t('today.kpiLabsStockSub', { labs: labs.length, low: lowStock.length })}</p>
        </Link>
      </div>

      {move.isError && <ErrorNote error={move.error} />}

      {/* Waiting room (4) + schedule by doctor (8) */}
      <div className="tw grid grid-cols-1 gap-6 xl:grid-cols-12">
        <section className={`flex flex-col xl:col-span-4 ${CARD}`}>
          <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4">
            <div>
              <h2 className="text-[15px] font-extrabold text-slate-900">{t('today.waitingTitle')}</h2>
              <p className="mt-0.5 text-xs text-slate-500">{t('today.waitingSub')}</p>
            </div>
            <span className="text-xs font-semibold tabular-nums text-teal-800">{clock}</span>
          </div>

          <div className="flex-1 divide-y divide-slate-100">
            {activeQueue.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-500">{t('today.waitingEmpty')}</div>
            ) : activeQueue.map((apt) => {
              const doc = apt.doctor_id ? doctorName.get(apt.doctor_id) ?? '' : ''
              const inChair = apt.status === 'in_session'
              const start = minutes(apt.starts_at)
              const dur = apt.ends_at ? Math.max(5, minutes(apt.ends_at) - start) : 30
              const elapsed = Math.max(0, nowMin - start)
              const pct = Math.min(100, Math.round((elapsed / dur) * 100))
              return (
                <div key={apt.id} className="space-y-3 p-5 text-xs transition-colors hover:bg-slate-50/60">
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex min-w-0 items-center gap-3">
                      <Avatar name={doc || apt.patientName} />
                      <div className="min-w-0">
                        <Link to={`/patients/${apt.patient_id}`} className="block truncate text-start text-[13px] font-semibold text-slate-900 hover:text-teal-700">
                          {apt.patientName}
                        </Link>
                        <div className="mt-0.5 truncate text-[11px] text-slate-500">
                          {[apt.chair_id && chairName.get(apt.chair_id), doc].filter(Boolean).join(' · ')}
                        </div>
                      </div>
                    </div>
                    <span className={`shrink-0 text-[11px] ${statusMeta[apt.status].cls}`}>{statusMeta[apt.status].label}</span>
                  </div>

                  <div className="flex items-center justify-between gap-2 text-[11px] text-slate-600">
                    <span className="truncate">{apt.planTitle ?? apt.notes ?? ''}</span>
                    <span className="shrink-0 tabular-nums text-slate-400">
                      {inChair ? `${elapsed} / ${dur}` : t('today.waitMin', { n: elapsed })}
                    </span>
                  </div>

                  {inChair && (
                    <div className="h-1 w-full overflow-hidden rounded-full bg-slate-100">
                      <div className="h-full rounded-full bg-teal-700" style={{ width: `${pct}%` }} />
                    </div>
                  )}

                  <div className="flex items-center gap-2 pt-0.5">
                    {inChair ? (
                      <button type="button" disabled={move.isPending} onClick={() => move.mutate({ id: apt.id, to: 'done' })}
                        className="inline-flex flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg bg-teal-700 px-3 py-2 text-xs font-medium text-white transition-colors hover:bg-teal-800">
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        <span>{t('today.finish')}</span>
                      </button>
                    ) : (
                      <button type="button" disabled={move.isPending} onClick={() => move.mutate({ id: apt.id, to: 'in_session' })}
                        className="inline-flex flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg bg-[#17212b] px-3 py-2 text-xs font-medium text-white transition-colors hover:bg-slate-800">
                        <UserCheck className="h-3.5 w-3.5" />
                        <span>{t('today.toChair')}</span>
                      </button>
                    )}
                    {seesMoney && (
                      <button type="button" onClick={() => pay(apt.patient_id)}
                        className="inline-flex items-center gap-1 whitespace-nowrap rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50">
                        <CreditCard className="h-3.5 w-3.5 text-teal-700" />
                        <span>{t('today.takePay')}</span>
                      </button>
                    )}
                  </div>
                </div>
              )
            })}

            {freeChairs.length > 0 && (
              <div className="bg-slate-50/50 px-5 py-3.5">
                <div className="mb-2 text-[11px] font-medium text-slate-500">{t('today.freeChairs')}</div>
                <div className="space-y-2">
                  {freeChairs.map((ch) => {
                    const next = todayAppointments.find((a) => a.chair_id === ch.id && a.status === 'booked' && minutes(a.starts_at) >= nowMin - 15)
                    return (
                      <div key={ch.id} className="flex items-center justify-between gap-2 text-xs">
                        <div>
                          <span className="font-semibold text-slate-800">{ch.name}</span>
                          <span className="mx-1.5 text-slate-300">·</span>
                          <span className="text-slate-500">{next ? t('today.freeUntil', { time: time(next.starts_at) }) : t('today.freeAllDay')}</span>
                        </div>
                        <button type="button" onClick={book} className="whitespace-nowrap font-medium text-teal-700 hover:text-teal-900 hover:underline">
                          + {t('today.bookShort')}
                        </button>
                      </div>
                    )
                  })}
                </div>
              </div>
            )}
          </div>
        </section>

        <section className={`flex flex-col overflow-hidden xl:col-span-8 ${CARD}`}>
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-5 py-4">
            <div>
              <h2 className="text-[15px] font-extrabold text-slate-900">{t('today.schedule')}</h2>
              <p className="mt-0.5 text-xs text-slate-500">{t('today.scheduleSub')}</p>
            </div>
            <button type="button" onClick={book}
              className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 transition-colors hover:border-teal-300 hover:text-teal-800">
              <Plus className="h-3.5 w-3.5" />
              <span>{t('shell.newAppointment')}</span>
            </button>
          </div>

          <div className={`grid flex-1 grid-cols-1 divide-y divide-slate-100 md:divide-x md:divide-y-0 rtl:md:divide-x-reverse ${
            visibleDoctors.length === 1 ? 'md:grid-cols-1' : visibleDoctors.length === 2 ? 'md:grid-cols-2' : 'md:grid-cols-3'
          }`}>
            {visibleDoctors.map((docId) => {
              const name = doctorName.get(docId) ?? '—'
              const docApts = todayAppointments.filter((a) => a.doctor_id === docId).sort((a, b) => a.starts_at.localeCompare(b.starts_at))
              const docChairs = [...new Set(docApts.map((a) => a.chair_id && chairName.get(a.chair_id)).filter(Boolean))]
              const openSlot = openSlotFor(docId)
              return (
                <div key={docId} className="flex flex-col">
                  <div className="flex items-center gap-3 border-b border-slate-100 bg-slate-50/50 px-4 py-3.5">
                    <Avatar name={name} />
                    <div className="min-w-0">
                      <div className="truncate text-xs font-semibold text-slate-900">{name}</div>
                      <div className="truncate text-[11px] text-slate-500">
                        {docChairs.length > 0 && <>{docChairs.join('، ')} · </>}
                        <span className="font-mono tabular-nums">{docApts.length}</span> {t('today.visits')}
                      </div>
                    </div>
                  </div>

                  <div className="flex-1 divide-y divide-slate-100">
                    {docApts.map((apt) => {
                      const st = isAwaiting(apt) ? statusMeta.awaiting : statusMeta[apt.status]
                      return (
                        <div key={apt.id} className="space-y-2 p-4 text-xs transition-colors hover:bg-slate-50/70">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-semibold tabular-nums text-slate-800">{time(apt.starts_at)}</span>
                            <span className={`text-[11px] ${st.cls}`}>{st.label}</span>
                          </div>
                          <Link to={`/patients/${apt.patient_id}`} className="block w-full truncate text-start text-[13px] font-semibold text-slate-900 hover:text-teal-700">
                            {apt.patientName}
                          </Link>
                          {(apt.planTitle || apt.notes) && <p className="line-clamp-2 text-[11px] text-slate-500">{apt.planTitle ?? apt.notes}</p>}
                          {apt.alerts && <p className="truncate text-[11px] font-medium text-red-600">{apt.alerts}</p>}

                          {!isAwaiting(apt) && (apt.status === 'booked' || apt.status === 'arrived') && (
                            <div className="pt-1">
                              {apt.status === 'booked' ? (
                                <button type="button" disabled={move.isPending} onClick={() => move.mutate({ id: apt.id, to: 'arrived' })}
                                  className="text-[11px] font-medium text-teal-700 hover:text-teal-900 hover:underline">
                                  {t('today.checkIn')}
                                </button>
                              ) : (
                                <button type="button" disabled={move.isPending} onClick={() => move.mutate({ id: apt.id, to: 'in_session' })}
                                  className="text-[11px] font-semibold text-slate-900 hover:text-teal-800 hover:underline">
                                  {t('today.admitArrow')}
                                </button>
                              )}
                            </div>
                          )}
                          {isAwaiting(apt) && (
                            <Link to="/appointments" className="text-[11px] font-medium text-amber-700 hover:underline">{t('today.confirmBooking')}</Link>
                          )}
                          {member.reviewsEnabled && apt.status === 'done' && (
                            <ReviewCell appointmentId={apt.id} patientName={apt.patientName} phone={apt.patientPhone} review={reviewOf.get(apt.id)} />
                          )}
                        </div>
                      )
                    })}

                    {openSlot && (
                      <button type="button" onClick={book}
                        className="flex w-full items-center justify-between px-4 py-3 text-[11px] font-medium text-slate-400 transition-colors hover:bg-teal-50/40 hover:text-teal-800">
                        <span className="font-mono tabular-nums">{openSlot}</span>
                        <span>+ {t('today.freeSlot')}</span>
                      </button>
                    )}
                  </div>
                </div>
              )
            })}
          </div>
        </section>
      </div>

      {/* Follow-up (7) + seven days of takings (5) */}
      <div className="tw grid grid-cols-1 gap-6 lg:grid-cols-12">
        <section className={`lg:col-span-7 ${CARD}`}>
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-5 pt-4">
            <div className="flex items-center gap-6">
              {seesMoney && (
                <button type="button" onClick={() => setFollowUpTab('installments')}
                  className={`relative whitespace-nowrap pb-3.5 text-xs font-medium transition-colors ${followUpTab === 'installments' ? 'font-semibold text-teal-800' : 'text-slate-500 hover:text-slate-900'}`}>
                  {t('today.tabInstallments', { n: openInstallments.length })}
                  {followUpTab === 'installments' && <span className="absolute inset-x-0 bottom-0 h-0.5 rounded-t-full bg-teal-700" />}
                </button>
              )}
              <button type="button" onClick={() => setFollowUpTab('recalls')}
                className={`relative whitespace-nowrap pb-3.5 text-xs font-medium transition-colors ${followUpTab === 'recalls' ? 'font-semibold text-teal-800' : 'text-slate-500 hover:text-slate-900'}`}>
                {t('today.tabRecalls', { n: recall.length })}
                {followUpTab === 'recalls' && <span className="absolute inset-x-0 bottom-0 h-0.5 rounded-t-full bg-teal-700" />}
              </button>
            </div>
          </div>

          {followUpTab === 'installments' && seesMoney ? (
            <div className="divide-y divide-slate-100">
              {openInstallments.length === 0 && <div className="p-8 text-center text-xs text-slate-500">{t('today.overdueNone')}</div>}
              {openInstallments.map((inst) => {
                const isOver = inst.status === 'overdue' || inst.status === 'in_grace'
                const isDue = inst.status === 'due'
                const plan = inst.treatment_plan_id ? planTitles.get(inst.treatment_plan_id) : null
                return (
                  <div key={inst.id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5 text-xs hover:bg-slate-50/70">
                    <div className="min-w-0">
                      <Link to={`/patients/${inst.patient_id}`} className="block truncate text-start font-semibold text-slate-900 hover:text-teal-700">{inst.full_name}</Link>
                      <div className="mt-0.5 text-[11px]">
                        <span className={isOver ? 'font-semibold text-red-600' : isDue ? 'font-semibold text-amber-700' : 'text-slate-500'}>
                          {isOver ? t('today.daysLate', { n: inst.days_overdue ?? 0 })
                            : isDue ? t('today.dueToday')
                            : t('today.dueOn', { date: date(inst.due_date) })}
                        </span>
                        <span className="mx-1.5 text-slate-300">·</span>
                        <span className="font-semibold tabular-nums text-slate-800">{num(inst.remaining)} {t('common.egp')}</span>
                        {plan && <><span className="mx-1.5 text-slate-300">·</span><span className="text-slate-500">{plan}</span></>}
                      </div>
                    </div>
                    <div className="flex shrink-0 items-center gap-2">
                      {inst.whatsapp_phone && inst.due_date && (
                        <a target="_blank" rel="noreferrer" title={t('today.remind')} aria-label={t('today.remind')}
                          href={waMessage(inst.whatsapp_phone, templates.installment({
                            name: inst.full_name ?? '', clinic: clinicName, amount: inst.remaining ?? 0, dueDate: inst.due_date, overdue: isOver,
                          }))}
                          className="rounded-lg border border-slate-200 p-1.5 text-slate-600 hover:border-teal-300 hover:text-teal-700">
                          <MessageSquare className="h-3.5 w-3.5" />
                        </a>
                      )}
                      <button type="button" onClick={() => inst.patient_id && pay(inst.patient_id)}
                        className="inline-flex items-center gap-1 rounded-lg bg-teal-700 px-3 py-1.5 text-[11px] font-medium text-white hover:bg-teal-800">
                        <CreditCard className="h-3 w-3" />
                        <span>{t('today.takePay')}</span>
                      </button>
                    </div>
                  </div>
                )
              })}
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {recall.length === 0 && <div className="p-8 text-center text-xs text-slate-500">{t('today.recallNone')}</div>}
              {recall.map((r) => (
                <div key={r.patient_id} className="flex items-center justify-between gap-3 px-5 py-3.5 text-xs hover:bg-slate-50/70">
                  <div>
                    <Link to={`/patients/${r.patient_id}`} className="font-semibold text-slate-900 hover:text-teal-700">{r.full_name}</Link>
                    <p className={`mt-0.5 text-[11px] ${r.status === 'overdue' ? 'font-medium text-red-600' : 'text-slate-500'}`}>
                      {r.recall_type === 'perio' ? t('today.recallPerio') : t('today.recallRoutine')}
                      {' · '}
                      {r.status === 'overdue' ? t('today.recallOverdue', { n: r.days_overdue ?? 0 }) : t('today.recallDue', { date: date(r.next_recall_due) })}
                    </p>
                  </div>
                  {r.whatsapp_phone && (
                    <a target="_blank" rel="noreferrer" href={waMessage(r.whatsapp_phone, templates.recall({ name: r.full_name ?? '', clinic: clinicName }))}
                      className="whitespace-nowrap rounded-lg border border-slate-200 px-3 py-1.5 text-[11px] font-medium text-slate-700 hover:border-teal-300 hover:text-teal-800">
                      {t('today.remindWa')}
                    </a>
                  )}
                </div>
              ))}
            </div>
          )}
        </section>

        {seesMoney ? (
          <section className={`flex flex-col justify-between p-5 lg:col-span-5 ${CARD}`}>
            <div className="flex items-start justify-between gap-2">
              <div>
                <h2 className="text-[15px] font-extrabold text-slate-900">{t('today.weekTitle')}</h2>
                <p className="mt-0.5 text-xs text-slate-500">
                  {t('today.weekTotal')}{' '}
                  <span className="font-semibold tabular-nums text-slate-800">{num(sevenDaySum)} {t('common.egp')}</span>
                </p>
              </div>
              <Link to="/cash" className="whitespace-nowrap text-xs font-medium text-teal-700 hover:underline">{t('nav.cash')} ←</Link>
            </div>
            <div className="mt-6 grid h-36 grid-cols-7 items-end gap-2.5">
              {weekData.map((d, i) => {
                const isToday = i === weekData.length - 1
                const heightPct = Math.max(10, Math.round((d.total / maxWeek) * 100))
                const label = isToday ? t('today.todayShort')
                  : new Date(`${d.day}T12:00:00`).toLocaleDateString(lang === 'ar' ? 'ar-EG' : 'en-GB', { weekday: 'short' })
                return (
                  <div key={d.day} className="flex h-full flex-col items-center justify-end gap-1.5">
                    <span className="font-mono text-[10px] font-medium tabular-nums text-slate-500">{(d.total / 1000).toFixed(1)}k</span>
                    <div className="flex h-24 w-full items-end justify-center">
                      <div className={`w-full max-w-[30px] rounded-t-md transition-all ${isToday ? 'bg-[#17212b]' : 'bg-teal-700/20 hover:bg-teal-700/35'}`}
                        style={{ height: `${heightPct}%` }} />
                    </div>
                    <span className={`text-[11px] ${isToday ? 'font-semibold text-slate-900' : 'text-slate-500'}`}>{label}</span>
                  </div>
                )
              })}
            </div>
          </section>
        ) : (
          <section className={`lg:col-span-5 ${CARD}`}>
            <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4">
              <h2 className="text-[15px] font-extrabold text-slate-900">{t('today.labTitle')}</h2>
              <Link to="/labs" className="text-xs font-medium text-teal-700 hover:underline">{t('nav.labs')} ←</Link>
            </div>
            <div className="divide-y divide-slate-100">
              {labs.length === 0 && <div className="p-8 text-center text-xs text-slate-500">{t('today.labNone')}</div>}
              {labs.map((l) => (
                <div key={l.id} className="flex items-center justify-between gap-3 px-5 py-3.5 text-xs">
                  <div>
                    <Link to={`/patients/${l.patient_id}`} className="font-semibold text-slate-900 hover:text-teal-700">{l.full_name}</Link>
                    <div className="mt-0.5 text-[11px] text-slate-500">{l.description}</div>
                  </div>
                  {(l.days_late ?? 0) > 0 && <span className="text-[11px] font-medium text-red-600">{t('today.lateDays', { n: l.days_late ?? 0 })}</span>}
                </div>
              ))}
            </div>
          </section>
        )}
      </div>

      {/* v3 dashboard panels: low stock and lab cases */}
      {(lowStock.length > 0 || (seesMoney && labs.length > 0)) && (
        <div className="tw grid grid-cols-1 gap-3.5 lg:grid-cols-2">
          <section className={CARD}>
            <div className="flex items-center justify-between border-b border-slate-100 px-[18px] py-3.5">
              <h2 className="text-[15px] font-extrabold text-slate-900">{t('today.lowStockTitle')}</h2>
              <Link to="/materials" className="text-[13px] font-bold text-teal-700 hover:underline">{t('nav.materials')}</Link>
            </div>
            {lowStock.length === 0 && <div className="p-8 text-center text-[13px] font-semibold text-slate-500">{t('mat.allStocked')}</div>}
            <div className="divide-y divide-slate-100">
              {lowStock.slice(0, 6).map((m) => {
                const pct = Math.min(100, ((m.on_hand ?? 0) / Math.max(1, m.min_stock ?? 1)) * 100)
                const red = pct < 50
                return (
                  <div key={m.material_id} className="flex items-center gap-4 px-[18px] py-3 text-[13.5px] font-bold text-slate-900">
                    <span className="min-w-0 flex-1 truncate">{m.name}</span>
                    <div className="h-1.5 w-28 overflow-hidden rounded-full bg-slate-100"><div className={`h-full rounded-full ${red ? 'bg-[#dc2626]' : 'bg-[#d48806]'}`} style={{ width: `${Math.max(6, pct)}%` }} /></div>
                    <span dir="ltr" className={`w-14 text-end tabular-nums ${red ? 'text-[#c0392b]' : 'text-[#a4620a]'}`}>{m.on_hand} / {m.min_stock}</span>
                  </div>
                )
              })}
            </div>
          </section>
          {seesMoney && (
            <section className={CARD}>
              <div className="flex items-center justify-between border-b border-slate-100 px-[18px] py-3.5">
                <h2 className="text-[15px] font-extrabold text-slate-900">{t('today.labTitle')}</h2>
                <Link to="/labs" className="text-[13px] font-bold text-teal-700 hover:underline">{t('nav.labs')}</Link>
              </div>
              {labs.length === 0 && <div className="p-8 text-center text-[13px] font-semibold text-slate-500">{t('today.labNone')}</div>}
              <div className="divide-y divide-slate-100">
                {labs.slice(0, 6).map((l) => (
                  <div key={l.id} className="flex items-center justify-between gap-3 px-[18px] py-3">
                    <div className="min-w-0">
                      <Link to={`/patients/${l.patient_id}`} className="block truncate text-[13.5px] font-bold text-slate-900 hover:text-teal-700">{l.full_name}</Link>
                      <span className="block truncate text-[12px] font-semibold text-slate-500">{[l.description, l.lab_name].filter(Boolean).join(' · ')}</span>
                    </div>
                    {(l.days_late ?? 0) > 0
                      ? <span className="shrink-0 rounded-md bg-[#fdeeee] px-2 py-0.5 text-[11.5px] font-bold text-[#c0392b]">{t('today.lateDays', { n: l.days_late ?? 0 })}</span>
                      : <span className="shrink-0 rounded-md bg-[#e8f0fc] px-2 py-0.5 text-[11.5px] font-bold text-[#2463c9]">{t('lab.col.atLab')}</span>}
                  </div>
                ))}
              </div>
            </section>
          )}
        </div>
      )}

      {/* Our own extras, in the same card style: online bookings, reviews, plans with no next visit. */}
      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-2">
        <PendingBookings />
        <FollowUpCard />
        {unscheduled.length > 0 && (
          <section className={`tw ${CARD}`}>
            <div className="border-b border-slate-100 px-5 py-4">
              <h2 className="text-[15px] font-extrabold text-slate-900">{t('today.unscheduled', { n: unscheduled.length })}</h2>
            </div>
            <div className="divide-y divide-slate-100">
              {unscheduled.map((u) => (
                <div key={u.treatment_plan_id} className="flex items-center justify-between gap-3 px-5 py-3.5 text-xs">
                  <div className="min-w-0">
                    <Link to={`/patients/${u.patient_id}`} className="font-semibold text-slate-900 hover:text-teal-700">{u.full_name}</Link>
                    <p className="mt-0.5 truncate text-[11px] text-slate-500">
                      <Link to={`/plans/${u.treatment_plan_id}`} className="hover:underline">{u.title}</Link>
                      {' · '}{t('today.remainingWork', { n: u.remaining_items ?? 0, amount: `${num(u.remaining_value)} ${t('common.egp')}` })}
                    </p>
                  </div>
                  {u.phone && (
                    <a target="_blank" rel="noreferrer" href={waMessage(u.phone, templates.nextSession({ name: u.full_name ?? '', clinic: clinicName, plan: u.title ?? '' }))}
                      className="whitespace-nowrap rounded-lg border border-slate-200 px-3 py-1.5 text-[11px] font-medium text-slate-700 hover:border-teal-300 hover:text-teal-800">
                      {t('today.book')}
                    </a>
                  )}
                </div>
              ))}
            </div>
          </section>
        )}
      </div>
    </div>
  )
}
