import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useMember } from '../auth/AuthProvider'
import { useI18n } from '../../i18n'
import { Modal } from '../../components/Modal'
import { ErrorNote } from '../../components/ErrorNote'
import { PatientPicker, type PickedPatient } from '../../components/PatientPicker'
import { getClinicCalendar, getDay, getPatientDoctor, getPatientPlans, saveAppointment, type DayAppointment, getClinicDoctors } from './api'
import { localDateOf, localToIso, minutesOfDay, minutesToTime, timeToMinutes } from './time'

const DURATIONS = [15, 30, 45, 60, 90, 120]

type Props = {
  onClose: () => void
  /** Editing / rescheduling an existing appointment. */
  appointment?: DayAppointment
  /** Defaults for a new appointment (from a calendar slot or a patient file). */
  initial?: { date?: string; time?: string; chairId?: string; patient?: PickedPatient; planId?: string }
}

export function AppointmentDialog({ onClose, appointment, initial }: Props) {
  const { clinicId, userId, role } = useMember()
  const { t, time: clock } = useI18n()
  const queryClient = useQueryClient()
  const calendar = useQuery({ queryKey: ['calendar', clinicId], queryFn: () => getClinicCalendar(clinicId) })

  const [patient, setPatient] = useState<PickedPatient | null>(
    appointment
      ? { id: appointment.patient_id, full_name: appointment.patientName, phone: appointment.patientPhone, medical_alerts: appointment.alerts }
      : initial?.patient ?? null,
  )
  const [planId, setPlanId] = useState(appointment?.treatment_plan_id ?? initial?.planId ?? '')
  const [chairId, setChairId] = useState(appointment?.chair_id ?? initial?.chairId ?? '')
  const [doctorId, setDoctorId] = useState(appointment?.doctor_id ?? (role === 'doctor' ? userId : ''))
  const [date, setDate] = useState(appointment ? localDateOf(appointment.starts_at) : initial?.date ?? '')
  const [time, setTime] = useState(appointment ? minutesToTime(minutesOfDay(appointment.starts_at)) : initial?.time ?? '')
  const [duration, setDuration] = useState(
    appointment ? Math.round((Date.parse(appointment.ends_at) - Date.parse(appointment.starts_at)) / 60000) : 30,
  )
  const [notes, setNotes] = useState(appointment?.notes ?? '')

  // Reception rarely books "for nobody": fall back to the patient's own doctor.
  const patientDoctor = useQuery({
    queryKey: ['patient-doctor', patient?.id],
    queryFn: () => getPatientDoctor(patient!.id),
    enabled: !!patient && !appointment,
  })
  useEffect(() => {
    if (!doctorId && patientDoctor.data) setDoctorId(patientDoctor.data)
  }, [patientDoctor.data, doctorId])

  const plans = useQuery({
    queryKey: ['patient-plans', patient?.id],
    queryFn: () => getPatientPlans(patient!.id),
    enabled: !!patient,
  })

  // New bookings go on working chairs only (the one this appointment already has stays listed).
  const chairs = (calendar.data?.chairs ?? []).filter((c) => c.active || c.id === appointment?.chair_id)
  const doctors = useQuery({ queryKey: ['clinic-doctors', clinicId], queryFn: () => getClinicDoctors(clinicId) })
  const effectiveChair = chairId || chairs[0]?.id || ''
  const slots = useMemo(() => {
    if (!calendar.data) return []
    const { opens_at, closes_at, slot_minutes } = calendar.data.hours
    const out: string[] = []
    for (let m = timeToMinutes(opens_at); m < timeToMinutes(closes_at); m += slot_minutes) out.push(minutesToTime(m))
    return out
  }, [calendar.data])

  // A doctor can be booked on two chairs at once (some work two chairs on purpose),
  // so this warns instead of refusing. Same chair is refused by the database.
  const doctorDay = useQuery({
    queryKey: ['day', clinicId, date, doctorId],
    queryFn: () => getDay(clinicId, date, doctorId),
    enabled: !!date && !!doctorId,
  })
  const clash = useMemo(() => {
    if (!date || !time || !doctorDay.data) return null
    const start = Date.parse(localToIso(date, time))
    const end = start + duration * 60000
    return doctorDay.data.find((a) => a.id !== appointment?.id && a.status !== 'no_show'
      && a.chair_id !== effectiveChair
      && Date.parse(a.starts_at) < end && Date.parse(a.ends_at) > start) ?? null
  }, [doctorDay.data, date, time, duration, appointment?.id, effectiveChair])

  // Every appointment belongs to a doctor: that is what puts it on his calendar,
  // and what decides whose collections and lab bills it counts towards.
  const needsDoctor = (doctors.data?.length ?? 0) > 0
  const valid = !!patient && !!effectiveChair && !!date && !!time && duration > 0 &&
    (!needsDoctor || !!doctorId)

  const save = useMutation({
    mutationFn: () => {
      const startsAt = localToIso(date, time)
      const endsAt = new Date(Date.parse(startsAt) + duration * 60000).toISOString()
      return saveAppointment(
        { clinicId, patientId: patient!.id, chairId: effectiveChair,
        doctorId: doctorId || null, planId: planId || null, startsAt, endsAt, notes },
        appointment?.id,
      )
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['day'] })
      queryClient.invalidateQueries({ queryKey: ['appointments'] })
      queryClient.invalidateQueries({ queryKey: ['today'] })
      onClose()
    },
  })

  function onSubmit(e: FormEvent) {
    e.preventDefault()
    if (valid && !save.isPending) save.mutate()
  }

  // The day strip: a week from the chosen day (or today).
  const { lang } = useI18n()
  const base = date || localDateOf(new Date().toISOString())
  const week = Array.from({ length: 7 }, (_, i) => {
    const d = new Date(`${base}T12:00:00`); d.setDate(d.getDate() + i)
    return localDateOf(d.toISOString())
  })
  const fmt = (d: string, o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat(lang === 'ar' ? 'ar-EG-u-nu-latn' : 'en-GB', o).format(new Date(`${d}T12:00:00`))
  // Everyone booked that day, so taken slots show as taken on each chair.
  const wholeDay = useQuery({ queryKey: ['day', clinicId, date, 'all'], queryFn: () => getDay(clinicId, date), enabled: !!date })
  const takenAt = (chair: string, slot: string) => {
    if (!date || !wholeDay.data) return false
    const start = Date.parse(localToIso(date, slot)); const end = start + duration * 60000
    return wholeDay.data.some((a) => a.id !== appointment?.id && a.chair_id === chair && a.status !== 'cancelled' && a.status !== 'no_show'
      && Date.parse(a.starts_at) < end && Date.parse(a.ends_at) > start)
  }
  const [nowIso] = useState(() => Date.now())
  const pastSlot = (slot: string) => !!date && Date.parse(localToIso(date, slot)) < nowIso - 5 * 60000
  const docName = doctors.data?.find((d) => d.user_id === doctorId)?.display_name
  const chairName = chairs.find((c) => c.id === effectiveChair)?.name
  const plan = plans.data?.find((p) => p.id === planId)
  const label = 'mb-2 block text-[11px] font-bold uppercase tracking-[.06em] text-slate-400'
  const chip = (on: boolean) => `h-10 whitespace-nowrap rounded-[10px] border px-3.5 text-[13.5px] font-bold transition-colors ${on ? 'border-[#d3cff8] bg-teal-50 text-teal-700' : 'border-slate-200 bg-white text-slate-900 hover:bg-slate-50'}`
  const initialsOf = (n: string) => n.trim().split(/\s+/).slice(0, 2).map((w) => w[0]).join('')

  return (
    <Modal title={appointment ? t('appt.edit') : t('appt.new')} onClose={onClose} wide>
      <form onSubmit={onSubmit} className="tw grid gap-4 lg:grid-cols-[minmax(0,1fr)_300px]">
        <div className="min-w-0 space-y-[18px]">
          <div>
            <span className={label}>{t('appt.patient')}</span>
            {patient ? (
              <div className="flex items-center gap-3 rounded-xl border border-slate-200 px-3.5 py-2.5">
                <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-teal-100 text-[12px] font-extrabold text-teal-700">{initialsOf(patient.full_name)}</span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[14px] font-bold text-slate-900">{patient.full_name}</span>
                  <span className="block text-[12px] font-semibold text-slate-500" dir="ltr" style={{ textAlign: 'start' }}>{patient.phone}</span>
                </span>
                {patient.medical_alerts && <span className="max-w-[45%] truncate rounded-md bg-[#fdeeee] px-2 py-0.5 text-[12px] font-bold text-[#c0392b]">{patient.medical_alerts}</span>}
                {!appointment && <button type="button" onClick={() => { setPatient(null); setPlanId('') }} className="text-[13px] font-bold text-teal-700 hover:underline">{t('appt.change')}</button>}
              </div>
            ) : (
              <div className="booking-picker"><PatientPicker value={patient} onChange={(p) => { setPatient(p); setPlanId('') }} /></div>
            )}
          </div>

          {patient && (plans.data?.length ?? 0) > 0 && (
            <div>
              <span className={label}>{t('appt.plan')}</span>
              <div className="flex flex-wrap gap-2">
                <button type="button" className={chip(!planId)} onClick={() => setPlanId('')}>{t('appt.noPlan')}</button>
                {plans.data!.map((p) => <button key={p.id} type="button" className={chip(planId === p.id)} onClick={() => setPlanId(p.id)}>{p.title}</button>)}
              </div>
            </div>
          )}

          <div>
            <span className={label}>{t('appt.duration')}</span>
            <div className="flex flex-wrap gap-2">
              {DURATIONS.map((d) => <button key={d} type="button" className={chip(duration === d)} onClick={() => setDuration(d)}>{t('appt.minutes', { n: d })}</button>)}
            </div>
          </div>

          {(doctors.data?.length ?? 0) > 0 && (
            <div>
              <span className={label}>{t('doc.doctor')}</span>
              <div className="flex flex-wrap gap-2">
                {doctors.data!.map((d) => <button key={d.user_id} type="button" className={chip(doctorId === d.user_id)} onClick={() => setDoctorId(d.user_id)}>{d.display_name}</button>)}
              </div>
            </div>
          )}

          <div>
            <span className={label}>{t('appt.date')}</span>
            <div className="grid grid-cols-7 gap-1.5">
              {week.map((d) => (
                <button key={d} type="button" onClick={() => { setDate(d); setTime('') }}
                  className={`grid rounded-xl border py-2 text-center transition-colors ${date === d ? 'border-[#d3cff8] bg-teal-50 text-teal-700' : 'border-slate-200 bg-white text-slate-900 hover:bg-slate-50'}`}>
                  <span className={`text-[11.5px] font-semibold ${date === d ? 'text-teal-700' : 'text-slate-500'}`}>{fmt(d, { weekday: 'short' })}</span>
                  <span className="text-[18px] font-extrabold leading-tight">{fmt(d, { day: 'numeric' })}</span>
                </button>
              ))}
            </div>
            <input type="date" value={date} aria-label={t('appt.date')} onChange={(e) => { setDate(e.target.value); setTime('') }}
              className="mt-2 h-9 rounded-[9px] border border-slate-200 px-3 text-[13px] font-semibold text-slate-700" />
          </div>

          {date && (
            <div>
              <span className={label}>{t('appt.availableTimes')}</span>
              <div className="space-y-3">
                {chairs.map((c) => (
                  <div key={c.id} className="grid gap-2 sm:grid-cols-[96px_minmax(0,1fr)]">
                    <span className="pt-2 text-[13.5px] font-extrabold text-slate-900">{c.name}</span>
                    <div className="flex flex-wrap gap-1.5">
                      {slots.filter((sl) => !pastSlot(sl) || (time === sl && effectiveChair === c.id)).map((sl) => {
                        const taken = takenAt(c.id, sl)
                        const on = time === sl && effectiveChair === c.id
                        return (
                          <button key={sl} type="button" disabled={taken} onClick={() => { setTime(sl); setChairId(c.id) }}
                            className={`h-9 min-w-[64px] rounded-[9px] border px-2 text-[13px] font-bold tabular-nums ${on ? 'border-teal-700 bg-teal-700 text-white'
                              : taken ? 'cursor-not-allowed border-slate-100 bg-slate-50 text-slate-300 line-through' : 'border-slate-200 bg-white text-slate-900 hover:border-teal-200 hover:bg-teal-50'}`}>
                            {clock(sl)}
                          </button>
                        )
                      })}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div>
            <span className={label}>{t('appt.notes')}</span>
            <input value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={200} placeholder={t('appt.notesHint')}
              className="h-10 w-full rounded-[10px] border border-slate-200 px-3.5 text-[13.5px] font-medium focus:border-teal-600 focus:outline-none" />
          </div>
        </div>

        <aside className="flex flex-col gap-3 lg:sticky lg:top-0 lg:self-start">
          <div className="rounded-[14px] border border-slate-200 p-[18px]">
            <h3 className="text-[15px] font-extrabold text-slate-900">{t('appt.summary')}</h3>
            <dl className="mt-3 space-y-2.5 text-[13px] font-semibold">
              {([
                [t('appt.patient'), patient?.full_name],
                [t('appt.plan'), plan?.title ?? (patient ? t('appt.noPlan') : null)],
                [t('doc.doctor'), docName],
                [t('appt.chair'), time ? chairName : null],
                [t('appt.when'), date && time ? `${fmt(date, { weekday: 'short', day: 'numeric', month: 'short' })} · ${clock(time)}` : null],
                [t('appt.duration'), t('appt.minutes', { n: duration })],
              ] as [string, string | null | undefined][]).map(([l, v]) => (
                <div key={l} className="flex items-start justify-between gap-3">
                  <dt className="text-slate-500">{l}</dt>
                  <dd className={`text-end font-extrabold ${v ? 'text-slate-900' : 'text-slate-300'}`}>{v || '—'}</dd>
                </div>
              ))}
            </dl>
          </div>
          {clash && (
            <p className="rounded-[10px] bg-[#fdf3e3] px-3.5 py-2.5 text-[12.5px] font-bold text-[#a4620a]" role="note">
              {t('err.doctorBusy')} ({clash.patientName} · {clock(minutesToTime(minutesOfDay(clash.starts_at)))})
            </p>
          )}
          {save.isError && <ErrorNote error={save.error} />}
          <button type="submit" disabled={!valid || save.isPending}
            className={`h-12 rounded-[10px] text-[14px] font-bold text-white ${valid ? 'bg-teal-700 hover:bg-teal-800' : 'bg-slate-300'}`}>
            {save.isPending ? t('common.saving') : !time ? t('appt.selectTime') : t('appt.save')}
          </button>
          <button type="button" onClick={onClose} className="h-10 rounded-[10px] border border-slate-200 bg-white text-[13.5px] font-bold text-slate-900 hover:bg-slate-50">{t('common.cancel')}</button>
        </aside>
      </form>
    </Modal>
  )
}
