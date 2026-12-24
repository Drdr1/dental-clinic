import { Link } from 'react-router'
import { useState } from 'react'
import { X } from 'lucide-react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useMember } from '../auth/AuthProvider'
import { useI18n } from '../../i18n'
import { Modal } from '../../components/Modal'
import { ErrorNote } from '../../components/ErrorNote'
import { templates, waMessage } from '../../lib/whatsapp'
import { assignDoctor, getClinicDoctors, saveAppointment, setAppointmentStatus, type AppointmentStatus, type DayAppointment } from './api'
import { localDateOf, localToIso, minutesOfDay, minutesToTime } from './time'
import { confirmBooking } from '../booking/api'
import { apptStatusKey } from './labels'

type Props = {
  appointment: DayAppointment; onClose: () => void; onEdit: () => void
  /** Show it as a panel beside the calendar instead of a window over it, with a quick time change. */
  docked?: boolean
  slot?: number
}

// What reception can do next from each status.
const NEXT: Record<string, AppointmentStatus[]> = {
  booked: ['arrived', 'no_show', 'cancelled'],
  arrived: ['in_session', 'done', 'booked'],
  in_session: ['done', 'arrived'],
  done: ['in_session'],
  no_show: ['booked'],
}

export function AppointmentDetails({ appointment: a, onClose, onEdit, docked, slot = 15 }: Props) {
  const { clinicName, clinicId } = useMember()
  const { t, lang } = useI18n()
  const queryClient = useQueryClient()
  const fmt = new Intl.DateTimeFormat(lang === 'ar' ? 'ar-EG-u-nu-latn' : 'en-EG', {
    weekday: 'long', day: 'numeric', month: 'long', hour: 'numeric', minute: '2-digit',
  })

  const status = useMutation({
    mutationFn: (s: AppointmentStatus) => setAppointmentStatus(a.id, s),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['day'] })
      queryClient.invalidateQueries({ queryKey: ['appointments'] })
      queryClient.invalidateQueries({ queryKey: ['week'] })
      queryClient.invalidateQueries({ queryKey: ['today'] })
      onClose()
    },
  })

  // An online booking nobody has confirmed yet: the only choices are to confirm it
  // (saying which doctor takes it, if none is set) or to turn it down.
  const awaiting = a.source === 'online' && !a.confirmed_at && a.status === 'booked'
  const doctors = useQuery({ queryKey: ['clinic-doctors', clinicId], queryFn: () => getClinicDoctors(clinicId), enabled: awaiting })
  const [doctorId, setDoctorId] = useState(a.doctor_id ?? '')
  const [rejecting, setRejecting] = useState(false)
  const confirm = useMutation({
    mutationFn: async () => {
      if (doctorId && doctorId !== a.doctor_id) await assignDoctor(a.id, doctorId)
      await confirmBooking(a.id)
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['day'] })
      queryClient.invalidateQueries({ queryKey: ['pending-bookings'] })
      queryClient.invalidateQueries({ queryKey: ['today'] })
      onClose()
    },
  })
  const needsDoctor = (doctors.data?.length ?? 0) > 0 && !doctorId

  // Quick change of day, start and length, straight from the panel.
  const durationOf = Math.max(slot, Math.round((Date.parse(a.ends_at) - Date.parse(a.starts_at)) / 60000))
  const [day, setDay] = useState(localDateOf(a.starts_at))
  const [start, setStart] = useState(minutesToTime(minutesOfDay(a.starts_at)))
  const [length, setLength] = useState(durationOf)
  const changed = day !== localDateOf(a.starts_at) || start !== minutesToTime(minutesOfDay(a.starts_at)) || length !== durationOf
  const retime = useMutation({
    mutationFn: async () => {
      const startsAt = localToIso(day, start)
      await saveAppointment({
        clinicId, patientId: a.patient_id, chairId: a.chair_id, doctorId: a.doctor_id, planId: a.treatment_plan_id,
        startsAt, endsAt: new Date(Date.parse(startsAt) + length * 60000).toISOString(), notes: a.notes ?? '',
      }, a.id)
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['day'] })
      queryClient.invalidateQueries({ queryKey: ['week'] })
      queryClient.invalidateQueries({ queryKey: ['month-counts'] })
      queryClient.invalidateQueries({ queryKey: ['today'] })
      onClose()
    },
  })
  const lengths = Array.from(new Set([...Array.from({ length: Math.floor(240 / slot) }, (_, i) => (i + 1) * slot), durationOf])).sort((x, y) => x - y)

  const body = (
      <div className="dialog-form">
        <p className="appt-when">{fmt.format(new Date(a.starts_at))}</p>
        <p>{awaiting
          ? <span className="badge appt-badge appt-awaiting">{t('book.awaiting')}</span>
          : <span className={`badge appt-badge appt-${a.status}`}>{t(apptStatusKey(a.status))}</span>}</p>

        {a.alerts && (
          <div className="medical-alert compact" role="note">
            <strong>{t('patient.alertTitle')}</strong>
            <p>{a.alerts}</p>
          </div>
        )}
        {a.planTitle && a.treatment_plan_id && (
          <p>{t('appt.plan')}: <Link to={`/plans/${a.treatment_plan_id}`}>{a.planTitle}</Link></p>
        )}
        {a.notes && <p className="muted">{a.notes}</p>}

        {awaiting ? (
          <div className="status-actions">
            {(doctors.data?.length ?? 0) > 0 && (
              <select className="cell-select" aria-label={t('doc.doctor')} value={doctorId} onChange={(e) => setDoctorId(e.target.value)}>
                <option value="" disabled>{t('doc.pick')}</option>
                {doctors.data!.map((d) => <option key={d.user_id} value={d.user_id}>{d.display_name}</option>)}
              </select>
            )}
            <button className="btn btn-primary" disabled={confirm.isPending || needsDoctor} onClick={() => confirm.mutate()}>{t('book.confirm')}</button>
            {rejecting ? (
              <>
                <button className="btn btn-danger" disabled={status.isPending} onClick={() => status.mutate('cancelled')}>{t('book.rejectSure')}</button>
                <button className="btn" onClick={() => setRejecting(false)}>{t('common.cancel')}</button>
              </>
            ) : (
              <button className="btn" onClick={() => setRejecting(true)}>{t('book.reject')}</button>
            )}
          </div>
        ) : (
        <div className="status-actions">
          {(NEXT[a.status] ?? []).map((s, i) => (
            <button key={s} className={`btn ${i === 0 ? 'btn-primary' : ''}`}
              disabled={status.isPending} onClick={() => status.mutate(s)}>
              {t(`appt.to.${s}` as Parameters<typeof t>[0])}
            </button>
          ))}
        </div>
        )}
        {docked && a.status === 'booked' && !awaiting && (
          <div className="appt-quick">
            <p className="appt-quick-title">{t('appt.quickTime')}</p>
            <div className="appt-quick-row">
              <label><span>{t('appt.date')}</span>
                <input type="date" value={day} onChange={(e) => e.target.value && setDay(e.target.value)} /></label>
              <label><span>{t('appt.col.time')}</span>
                <input type="time" step={slot * 60} value={start} onChange={(e) => e.target.value && setStart(e.target.value)} /></label>
              <label><span>{t('appt.length')}</span>
                <select value={length} onChange={(e) => setLength(Number(e.target.value))}>
                  {lengths.map((n) => <option key={n} value={n}>{t('today.slotMin', { n })}</option>)}
                </select></label>
            </div>
            {changed && (
              <div className="appt-quick-actions">
                <button className="btn btn-primary btn-small" disabled={retime.isPending} onClick={() => retime.mutate()}>
                  {retime.isPending ? t('common.saving') : t('common.save')}</button>
                <button className="btn btn-small" onClick={() => { setDay(localDateOf(a.starts_at)); setStart(minutesToTime(minutesOfDay(a.starts_at))); setLength(durationOf) }}>
                  {t('common.cancel')}</button>
              </div>
            )}
            {retime.isError && <ErrorNote error={retime.error} />}
          </div>
        )}
        {confirm.isError && <ErrorNote error={confirm.error} />}
        {status.isError && <ErrorNote error={status.error} />}

        <div className="row-actions">
          <span className="head-actions">
            <Link className="btn btn-small" to={`/patients/${a.patient_id}`}>{t('appt.openFile')}</Link>
            {a.status === 'booked' && <button className="btn btn-small" onClick={onEdit}>{t('appt.reschedule')}</button>}
            {a.patientPhone && a.status === 'booked' && (
              <a className="btn btn-small" target="_blank" rel="noreferrer"
                href={waMessage(a.patientPhone, templates.appointment({ name: a.patientName, clinic: clinicName, startsAt: a.starts_at }))}>
                {t('appt.confirmWhatsapp')}
              </a>
            )}
            {/* Leaving the sheet comes last, under everything it could be mistaken for. */}
            {!docked && <button className="btn btn-small" onClick={onClose}>{t('common.close')}</button>}
          </span>
        </div>
      </div>
  )

  return docked ? (
    <section className="panel appt-panel" aria-label={a.patientName}>
      <div className="appt-panel-head">
        <h2>{a.patientName}</h2>
        <button type="button" onClick={onClose} aria-label={t('common.close')}><X className="h-4 w-4" /></button>
      </div>
      {body}
    </section>
  ) : <Modal title={a.patientName} onClose={onClose}>{body}</Modal>
}
