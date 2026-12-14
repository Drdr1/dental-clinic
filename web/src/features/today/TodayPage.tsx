import { useEffect, useState, type ReactNode } from 'react'
import { Link, useNavigate } from 'react-router'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { AlertTriangle } from 'lucide-react'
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
import { treatColor } from '../../lib/treatColor'

const AGENDA_ORDER = ['overdue', 'in_grace', 'due', 'upcoming']
const minutes = (iso: string) => { const d = new Date(iso); return d.getHours() * 60 + d.getMinutes() }
const hhmm = (m: number) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`
const toMin = (t: string | null | undefined, fallback: number) => {
  if (!t) return fallback
  const [h, m] = t.split(':').map(Number)
  return h * 60 + (m || 0)
}
const num = (n: number | null | undefined) => (n ?? 0).toLocaleString('en-US')

const CARD = 'rounded-[14px] border border-[#dce6ed] bg-white'
const BTN = 'inline-flex min-h-[44px] shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-lg border border-[#dce6ed] bg-white px-[15px] text-[13px] font-bold text-[#142a3c] transition-colors hover:border-[#7ea7cd] disabled:opacity-50'
const BTN_PRIMARY = 'inline-flex min-h-[44px] shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-lg border border-[#115bab] bg-[#115bab] px-[15px] text-[13px] font-bold text-white transition-colors hover:bg-[#0d4a8c] disabled:opacity-50'
const PILL = 'inline-flex min-h-[26px] shrink-0 items-center whitespace-nowrap rounded-md px-2.5 text-[12px] font-bold'

function CardHead({ title, link, to, extra }: { title: string; link?: string; to?: string; extra?: ReactNode }) {
  return (
    <div className="flex min-h-[44px] items-center justify-between gap-3 pb-3.5">
      <h2 className="text-[18px] font-bold text-[#142a3c]">{title}</h2>
      {extra}
      {link && to && <Link to={to} className="text-[13px] font-bold text-[#115bab] hover:underline">{link}</Link>}
    </div>
  )
}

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
  const [docFilter, setDocFilter] = useState('')
  const [now, setNow] = useState(() => new Date())
  useEffect(() => { const id = setInterval(() => setNow(new Date()), 60_000); return () => clearInterval(id) }, [])

  if (q.isPending) return <section className="page"><Skeleton variant="cards" rows={4} /><Skeleton rows={4} /></section>
  if (q.isError) return <section className="page"><ErrorNote error={q.error} onRetry={() => q.refetch()} /></section>

  const { agenda, recall, labs, unscheduled, planTitles, appointments, lowStock, collectedToday, paymentsToday, week } = q.data
  const doctorName = new Map((doctors.data ?? []).map((d) => [d.user_id, d.display_name]))
  const chairs = (calendar.data?.chairs ?? []).filter((c) => c.active || appointments.some((a) => a.chair_id === c.id))
  const chairName = new Map((calendar.data?.chairs ?? []).map((c) => [c.id, c.name]))
  const isMine = (a: DayAppointment) => role === 'doctor' ? a.doctor_id === member.userId : !docFilter || a.doctor_id === docFilter

  const todayAppointments = appointments.filter((a) => a.status !== 'cancelled' && a.status !== 'no_show' && isMine(a))
  const doneCount = todayAppointments.filter((a) => a.status === 'done').length

  const weekData = week.map((d, i) => (i === week.length - 1 ? { ...d, total: collectedToday } : d))
  const sevenDaySum = weekData.reduce((s, d) => s + d.total, 0)
  const maxWeek = Math.max(1, ...weekData.map((d) => d.total))

  const openInstallments = [...agenda].sort(
    (a, b) => AGENDA_ORDER.indexOf(a.status ?? '') - AGENDA_ORDER.indexOf(b.status ?? '') || (a.due_date ?? '').localeCompare(b.due_date ?? ''),
  )
  const overdueRows = agenda.filter((a) => a.status === 'overdue')
  const overdueAmount = overdueRows.reduce((s, r) => s + (r.remaining ?? 0), 0)

  const nowMin = now.getHours() * 60 + now.getMinutes()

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
  // The design's waiting room: who is in a chair, then waiting (longest first), then the next booked, then done.
  const byStart = (a: DayAppointment, b: DayAppointment) => a.starts_at.localeCompare(b.starts_at)
  const room = [
    ...activeQueue,
    ...todayAppointments.filter((a) => a.status === 'booked').sort(byStart),
    ...todayAppointments.filter((a) => a.status === 'done').sort(byStart).reverse(),
  ]
  const waitingNow = todayAppointments.filter((a) => a.status === 'arrived')
  const longestWait = Math.max(0, ...waitingNow.map((a) => nowMin - minutes(a.starts_at)))
  const firstWaiting = waitingNow.slice().sort(byStart)[0]?.id

  // One column per doctor: the doctors booked today (a doctor sees only their own).
  const bookedDoctors = [...new Set(todayAppointments.map((a) => a.doctor_id).filter((d): d is string => !!d))]
  const visibleDoctors = role === 'doctor'
    ? [member.userId]
    : docFilter ? [docFilter]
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
  const freeChairs = chairs.filter((ch) => !todayAppointments.some((a) => a.chair_id === ch.id && (a.status === 'in_session' || a.status === 'arrived')))

  const pill = (a: DayAppointment) => {
    if (isAwaiting(a)) return <span className={`${PILL} bg-[#fff2d9] text-[#915406]`}>{t('book.awaiting')}</span>
    if (a.status === 'in_session') return <span className={`${PILL} bg-[#eaf2fc] text-[#115bab]`}>{t('today.pill.inChair')}</span>
    if (a.status === 'arrived') return <span className={`${PILL} bg-[#eef2f5] text-[#33495b]`}>{t('today.pill.waiting', { n: Math.max(0, nowMin - minutes(a.starts_at)) })}</span>
    if (a.status === 'done') return <span className={`${PILL} bg-[#eef2f5] text-[#566c7d]`}>{t('today.pill.done')}</span>
    return <span className={`${PILL} bg-[#eef2f5] text-[#33495b]`}>{t('today.pill.booked')}</span>
  }
  const action = (a: DayAppointment) => {
    if (isAwaiting(a)) return <Link to="/appointments" className={BTN}>{t('today.confirmBooking')}</Link>
    if (a.status === 'in_session') return <button type="button" disabled={move.isPending} onClick={() => move.mutate({ id: a.id, to: 'done' })} className={BTN}>{t('today.endVisit')}</button>
    if (a.status === 'arrived') return <button type="button" disabled={move.isPending} onClick={() => move.mutate({ id: a.id, to: 'in_session' })} className={a.id === firstWaiting ? BTN_PRIMARY : BTN}>{t('today.toChairV4')}</button>
    if (a.status === 'booked') return <button type="button" disabled={move.isPending} onClick={() => move.mutate({ id: a.id, to: 'arrived' })} className={BTN}>{t('today.checkInV4')}</button>
    if (a.status === 'done' && seesMoney) return <button type="button" onClick={() => pay(a.patient_id)} className={BTN}>{t('today.collect')}</button>
    return null
  }
  const overdueCount = overdueRows.length

  return (
    <div className="page tw space-y-[22px]">
      {/* Title row */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h1 className="text-[28px] font-bold leading-tight text-[#142a3c]">{t('today.title')}</h1>
        <div className="flex flex-wrap items-center gap-4">
          <small className="text-[13px] text-[#566c7d]">{date(now.toISOString())}</small>
          {role !== 'doctor' && (doctors.data?.length ?? 0) > 1 && (
            <select value={docFilter} onChange={(e) => setDocFilter(e.target.value)} aria-label={t('today.allDoctors')}
              className="min-h-[46px] max-w-[230px] rounded-lg border border-[#dce6ed] bg-white px-3.5 text-[14px] font-semibold text-[#142a3c]">
              <option value="">{t('today.allDoctors')}</option>
              {(doctors.data ?? []).map((d) => <option key={d.user_id} value={d.user_id}>{d.display_name}</option>)}
            </select>
          )}
        </div>
      </div>

      {/* KPI tiles */}
      <div className="grid grid-cols-2 gap-[18px] lg:grid-cols-4">
        <Kpi label={t('today.kpiAppointments')} value={num(todayAppointments.length)} sub={t('today.kpiVisitsDone', { n: doneCount })} />
        <Kpi label={t('today.kpiWaiting')} value={num(waitingNow.length)}
          sub={waitingNow.length ? t('today.kpiWaitingSub', { n: longestWait }) : t('today.kpiWaitingNone')} />
        {seesMoney ? (
          <Kpi to="/cash" label={t('today.kpiCollected')} value={num(collectedToday)} unit={t('common.egp')}
            sub={t('today.kpiPayments', { n: paymentsToday })} />
        ) : (
          <Kpi label={t('today.kpiUnscheduled')} value={num(unscheduled.length)} sub={t('today.kpiUnscheduledSub')} />
        )}
        {seesMoney ? (
          <Kpi label={t('today.kpiInstallments')} value={num(overdueCount)} danger={overdueCount > 0}
            sub={overdueCount ? `${num(overdueAmount)} ${t('common.egp')}` : t('today.overdueNone')} />
        ) : (
          <Kpi to={labs.length ? '/labs' : '/materials'} label={t('today.kpiLabsStock')} value={num(labs.length + lowStock.length)}
            sub={t('today.kpiLabsStockSub', { labs: labs.length, low: lowStock.length })} />
        )}
      </div>

      {move.isError && <ErrorNote error={move.error} />}

      {/* Waiting room + doctors' schedule */}
      <div className="grid grid-cols-1 items-start gap-[18px] xl:grid-cols-2">
        <section className={`p-[18px] ${CARD}`}>
          <CardHead title={t('today.waitingRoom')} link={t('today.viewAll')} to="/appointments" />
          {room.length === 0 && <p className="border-t border-[#dce6ed] py-8 text-center text-[13px] text-[#566c7d]">{t('today.waitingEmpty')}</p>}
          {room.slice(0, 6).map((a) => {
            const doc = a.doctor_id ? doctorName.get(a.doctor_id) ?? '' : ''
            return (
              <div key={a.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 border-t border-[#dce6ed] py-3">
                <div className="min-w-0 flex-1 basis-full sm:basis-0">
                  <Link to={`/patients/${a.patient_id}`} className="flex items-center gap-1.5 text-[15px] font-bold text-[#142a3c] hover:text-[#115bab]">
                    <span className="truncate">{a.patientName}</span>
                    {a.alerts && <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-[#af3338]" aria-label={a.alerts} />}
                  </Link>
                  <p className="mt-0.5 truncate text-[12.5px] text-[#566c7d]">{[a.planTitle ?? a.notes, doc].filter(Boolean).join(' · ')}</p>
                </div>
                <span className="w-12 shrink-0 text-[14px] tabular-nums text-[#142a3c]">{time(a.starts_at)}</span>
                <span className="flex w-[90px] shrink-0 justify-center">{pill(a)}</span>
                <span className="ms-auto flex w-[112px] shrink-0 justify-end">{action(a)}</span>
              </div>
            )
          })}
          {freeChairs.length > 0 && (
            <div className="border-t border-[#dce6ed] pt-3">
              <p className="mb-1.5 text-[12.5px] font-bold text-[#566c7d]">{t('today.freeChairs')}</p>
              {freeChairs.map((ch) => {
                const next = todayAppointments.find((x) => x.chair_id === ch.id && x.status === 'booked' && minutes(x.starts_at) >= nowMin - 15)
                return (
                  <div key={ch.id} className="flex items-center justify-between gap-2 py-1 text-[13px]">
                    <span><b className="text-[#142a3c]">{ch.name}</b><span className="mx-1.5 text-[#c9d6e0]">·</span>
                      <span className="text-[#566c7d]">{next ? t('today.freeUntil', { time: time(next.starts_at) }) : t('today.freeAllDay')}</span></span>
                    <button type="button" onClick={book} className="font-bold text-[#115bab] hover:underline">+ {t('today.bookShort')}</button>
                  </div>
                )
              })}
            </div>
          )}
        </section>

        <section className={`p-[18px] ${CARD}`}>
          <CardHead title={t('today.doctorsSchedule')} link={t('today.openCalendar')} to="/appointments" />
          <div className={`grid gap-[18px] ${visibleDoctors.length > 1 ? 'sm:grid-cols-2' : ''}`}>
            {visibleDoctors.map((docId) => {
              const name = doctorName.get(docId) ?? '—'
              const docApts = todayAppointments.filter((a) => a.doctor_id === docId).sort(byStart)
              const docChairs = [...new Set(docApts.map((a) => a.chair_id && chairName.get(a.chair_id)).filter(Boolean))]
              const openSlot = openSlotFor(docId)
              return (
                <div key={docId} className="min-w-0">
                  <p className="text-[15px] font-bold text-[#142a3c]">{name}</p>
                  <p className="mb-2.5 mt-1 text-[12.5px] text-[#566c7d]">{docChairs.length ? docChairs.join('، ') : t('today.visitsN', { n: docApts.length })}</p>
                  <div className="space-y-2">
                    {docApts.map((a) => {
                      const live = a.status === 'in_session'
                      return (
                        <div key={a.id} style={treatColor(a.planTitle ?? a.notes)}
                          className={`rounded-lg p-3.5 ${live ? 'bg-[#eaf2fc] shadow-[inset_-3px_0_0_#115bab] ltr:shadow-[inset_3px_0_0_#115bab]' : 'bg-[#f3f7fa]'} ${a.status === 'done' ? 'opacity-70' : ''}`}>
                          <div className="flex items-center justify-between gap-2">
                            <div className="min-w-0">
                              <Link to={`/patients/${a.patient_id}`} className="block truncate text-[14px] font-bold text-[#142a3c] hover:text-[#115bab]">{a.patientName}</Link>
                              <p className="mt-0.5 flex items-center gap-1.5 truncate text-[12.5px] text-[#566c7d]">
                                <span className="h-2 w-2 shrink-0 rounded-full bg-[var(--tc)]" />
                                <span className="truncate">{a.planTitle ?? a.notes ?? statusMeta[a.status]?.label}</span>
                              </p>
                            </div>
                            <span className="shrink-0 text-[14px] tabular-nums text-[#142a3c]">{time(a.starts_at)}</span>
                          </div>
                          {a.alerts && <p className="mt-1 truncate text-[12px] font-semibold text-[#af3338]">{a.alerts}</p>}
                          {member.reviewsEnabled && a.status === 'done' && (
                            <div className="mt-1.5"><ReviewCell appointmentId={a.id} patientName={a.patientName} phone={a.patientPhone} review={reviewOf.get(a.id)} /></div>
                          )}
                        </div>
                      )
                    })}
                    {openSlot && (
                      <button type="button" onClick={book} className="flex w-full items-center justify-between gap-2 rounded-lg bg-[#f3f7fa] p-3.5 text-start transition-colors hover:bg-[#eaf2fc]">
                        <span>
                          <b className="block text-[14px] text-[#115bab]">{t('today.slotFree')}</b>
                          <small className="text-[12.5px] text-[#566c7d]">{t('today.slotMin', { n: step })}</small>
                        </span>
                        <span className="text-[14px] tabular-nums text-[#142a3c]">{openSlot}</span>
                      </button>
                    )}
                    {docApts.length === 0 && !openSlot && <p className="py-4 text-center text-[13px] text-[#566c7d]">—</p>}
                  </div>
                </div>
              )
            })}
          </div>
        </section>
      </div>

      {/* Today's follow-ups + online booking requests */}
      <div className="grid grid-cols-1 items-start gap-[18px] xl:grid-cols-2">
        <section className={`p-[18px] ${CARD}`}>
          <CardHead title={t('today.followUps')} />
          {recall.length === 0 && <p className="border-t border-[#dce6ed] py-8 text-center text-[13px] text-[#566c7d]">{t('today.recallNone')}</p>}
          {recall.slice(0, 8).map((r) => (
            <div key={r.patient_id} className="flex items-center gap-3 border-t border-[#dce6ed] py-3">
              <div className="min-w-0 flex-1">
                <Link to={`/patients/${r.patient_id}`} className="block truncate text-[15px] font-bold text-[#142a3c] hover:text-[#115bab]">{r.full_name}</Link>
                <p className={`mt-0.5 truncate text-[12.5px] ${r.status === 'overdue' ? 'text-[#af3338]' : 'text-[#566c7d]'}`}>
                  {r.recall_type === 'perio' ? t('today.recallPerio') : t('today.recallRoutine')}
                  {' · '}
                  {r.status === 'overdue' ? t('today.recallOverdue', { n: r.days_overdue ?? 0 }) : t('today.recallDue', { date: date(r.next_recall_due) })}
                </p>
              </div>
              {r.whatsapp_phone && (
                <a target="_blank" rel="noreferrer" className={BTN}
                  href={waMessage(r.whatsapp_phone, templates.recall({ name: r.full_name ?? '', clinic: clinicName }))}>{t('today.whatsapp')}</a>
              )}
            </div>
          ))}
        </section>
        <PendingBookings />
      </div>

      {/* Overdue installments + needs your attention */}
      <div className="grid grid-cols-1 items-start gap-[18px] xl:grid-cols-2">
        {seesMoney && (
          <section className={`p-[18px] ${CARD}`}>
            <CardHead title={t('today.overdueInstallments')} />
            {openInstallments.length === 0 && <p className="border-t border-[#dce6ed] py-8 text-center text-[13px] text-[#566c7d]">{t('today.overdueNone')}</p>}
            {openInstallments.slice(0, 8).map((inst) => {
              const isOver = inst.status === 'overdue' || inst.status === 'in_grace'
              const isDue = inst.status === 'due'
              const plan = inst.treatment_plan_id ? planTitles.get(inst.treatment_plan_id) : null
              return (
                <div key={inst.id} className="flex items-center gap-3 border-t border-[#dce6ed] py-3">
                  <div className="min-w-0 flex-1">
                    <Link to={`/patients/${inst.patient_id}`} className="block truncate text-[15px] font-bold text-[#142a3c] hover:text-[#115bab]">{inst.full_name}</Link>
                    <p className="mt-0.5 truncate text-[12.5px] text-[#566c7d]">
                      <span className={isOver ? 'text-[#af3338]' : isDue ? 'text-[#915406]' : ''}>
                        {isOver ? t('today.daysLate', { n: inst.days_overdue ?? 0 }) : isDue ? t('today.dueToday') : t('today.dueOn', { date: date(inst.due_date) })}
                      </span>
                      {' · '}<span className="tabular-nums">{num(inst.remaining)} {t('common.egp')}</span>
                      {plan && <> · {plan}</>}
                    </p>
                  </div>
                  <button type="button" onClick={() => inst.patient_id && pay(inst.patient_id)} className={BTN}>{t('today.collect')}</button>
                  {inst.whatsapp_phone && inst.due_date && (
                    <a target="_blank" rel="noreferrer" className={BTN}
                      href={waMessage(inst.whatsapp_phone, templates.installment({
                        name: inst.full_name ?? '', clinic: clinicName, amount: inst.remaining ?? 0, dueDate: inst.due_date, overdue: isOver,
                      }))}>{t('today.whatsapp')}</a>
                  )}
                </div>
              )
            })}
          </section>
        )}

        <section className={`p-[18px] ${CARD}`}>
          <CardHead title={t('today.attention')} />
          {labs.length + lowStock.length === 0 && <p className="border-t border-[#dce6ed] py-8 text-center text-[13px] text-[#566c7d]">{t('today.attentionNone')}</p>}
          {labs.slice(0, 5).map((l) => (
            <div key={l.id} className="flex items-center gap-3 border-t border-[#dce6ed] py-3">
              <div className="min-w-0 flex-1">
                <Link to={`/patients/${l.patient_id}`} className="block truncate text-[15px] font-bold text-[#142a3c] hover:text-[#115bab]">
                  {[l.description, l.lab_name].filter(Boolean).join(' · ') || l.full_name}
                </Link>
                <p className="mt-0.5 truncate text-[12.5px] text-[#566c7d]">
                  {l.full_name}{(l.days_late ?? 0) > 0 && <> · <span className="text-[#af3338]">{t('today.lateDays', { n: l.days_late ?? 0 })}</span></>}
                </p>
              </div>
              <Link to="/labs" className="text-[13px] font-bold text-[#115bab] hover:underline">{t('nav.labs')}</Link>
            </div>
          ))}
          {lowStock.slice(0, 5).map((m) => (
            <div key={m.material_id} className="flex items-center gap-3 border-t border-[#dce6ed] py-3">
              <div className="min-w-0 flex-1">
                <p className="truncate text-[15px] font-bold text-[#142a3c]">{m.name} · <span className="tabular-nums">{m.on_hand}</span> {m.unit}</p>
                <p className="mt-0.5 truncate text-[12.5px] text-[#566c7d]">{t('today.minStock', { n: m.min_stock ?? 0 })}</p>
              </div>
              <Link to="/materials" className="text-[13px] font-bold text-[#115bab] hover:underline">{t('nav.materials')}</Link>
            </div>
          ))}
        </section>
      </div>

      {/* Ours, kept in the same card style: reviews to follow up, plans with no next visit, the week's takings. */}
      <div className="grid grid-cols-1 items-start gap-[18px] xl:grid-cols-2">
        <FollowUpCard />
        {unscheduled.length > 0 && (
          <section className={`p-[18px] ${CARD}`}>
            <CardHead title={t('today.unscheduled', { n: unscheduled.length })} />
            {unscheduled.map((u) => (
              <div key={u.treatment_plan_id} className="flex items-center gap-3 border-t border-[#dce6ed] py-3">
                <div className="min-w-0 flex-1">
                  <Link to={`/patients/${u.patient_id}`} className="block truncate text-[15px] font-bold text-[#142a3c] hover:text-[#115bab]">{u.full_name}</Link>
                  <p className="mt-0.5 truncate text-[12.5px] text-[#566c7d]">
                    <Link to={`/plans/${u.treatment_plan_id}`} className="hover:underline">{u.title}</Link>
                    {' · '}{t('today.remainingWork', { n: u.remaining_items ?? 0, amount: `${num(u.remaining_value)} ${t('common.egp')}` })}
                  </p>
                </div>
                {u.phone && (
                  <a target="_blank" rel="noreferrer" className={BTN}
                    href={waMessage(u.phone, templates.nextSession({ name: u.full_name ?? '', clinic: clinicName, plan: u.title ?? '' }))}>{t('today.book')}</a>
                )}
              </div>
            ))}
          </section>
        )}
        {seesMoney && (
          <section className={`p-[18px] ${CARD}`}>
            <CardHead title={t('today.weekTitle')} link={t('nav.cash')} to="/cash" />
            <p className="-mt-2 text-[12.5px] text-[#566c7d]">{t('today.weekTotal')} <b className="tabular-nums text-[#142a3c]">{num(sevenDaySum)} {t('common.egp')}</b></p>
            <div className="mt-5 grid h-36 grid-cols-7 items-end gap-2.5">
              {weekData.map((d, i) => {
                const isToday = i === weekData.length - 1
                const h = Math.max(10, Math.round((d.total / maxWeek) * 100))
                const label = isToday ? t('today.todayShort')
                  : new Date(`${d.day}T12:00:00`).toLocaleDateString(lang === 'ar' ? 'ar-EG' : 'en-GB', { weekday: 'short' })
                return (
                  <div key={d.day} className="flex h-full flex-col items-center justify-end gap-1.5">
                    <span className="text-[10.5px] tabular-nums text-[#566c7d]">{(d.total / 1000).toFixed(1)}k</span>
                    <div className="flex h-24 w-full items-end justify-center">
                      <div className={`w-full max-w-[30px] rounded-t-md ${isToday ? 'bg-[#115bab]' : 'bg-[#cfe2f6]'}`} style={{ height: `${h}%` }} />
                    </div>
                    <span className={`text-[11px] ${isToday ? 'font-bold text-[#142a3c]' : 'text-[#566c7d]'}`}>{label}</span>
                  </div>
                )
              })}
            </div>
          </section>
        )}
      </div>
    </div>
  )
}

function Kpi({ label, value, unit, sub, to, danger }: { label: string; value: string; unit?: string; sub: string; to?: string; danger?: boolean }) {
  const body = (
    <>
      <p className="text-[13px] text-[#566c7d]">{label}</p>
      <p className={`mt-2.5 flex items-baseline gap-1.5 text-[30px] font-bold leading-none tabular-nums ${danger ? 'text-[#af3338]' : 'text-[#142a3c]'}`}>
        <span>{value}</span>{unit && <span className="text-[26px]">{unit}</span>}
      </p>
      <p className="mt-2.5 truncate text-[13px] text-[#566c7d]">{sub}</p>
    </>
  )
  const cls = `block min-h-[132px] p-[22px] ${CARD}`
  return to ? <Link to={to} className={`${cls} transition-colors hover:border-[#7ea7cd]`}>{body}</Link> : <div className={cls}>{body}</div>
}
