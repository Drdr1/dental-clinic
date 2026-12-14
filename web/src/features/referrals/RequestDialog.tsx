import { useState, type FormEvent } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useI18n } from '../../i18n'
import { Modal } from '../../components/Modal'
import { ErrorNote } from '../../components/ErrorNote'
import { useMember } from '../auth/AuthProvider'
import { getClinicDoctors } from '../appointments/api'
import { createReferral, type ReferralKind, type Urgency } from './api'

const URGENCIES: Urgency[] = ['routine', 'urgent', 'emergency']

/** Ask for a consultation or refer the patient: saved to the register, then the form opens for printing. */
export function RequestDialog({ kind, patientId, primaryDoctorId, onClose }: {
  kind: ReferralKind; patientId: string; primaryDoctorId: string | null; onClose: () => void
}) {
  const { t } = useI18n()
  const { clinicId, userId, role } = useMember()
  const qc = useQueryClient()
  const doctors = useQuery({ queryKey: ['clinic-doctors', clinicId], queryFn: () => getClinicDoctors(clinicId) })
  const meDoctor = (role === 'doctor' || role === 'owner') && doctors.data?.some((d) => d.user_id === userId)
  const [doctorId, setDoctorId] = useState<string | null>(null)
  const [toWhom, setToWhom] = useState('')
  const [specialty, setSpecialty] = useState('')
  const [reason, setReason] = useState('')
  const [urgency, setUrgency] = useState<Urgency>('routine')
  const docId = doctorId ?? (meDoctor ? userId : primaryDoctorId) ?? ''

  const save = useMutation({
    mutationFn: async (win: Window | null) => {
      const id = await createReferral({ clinicId, patientId, kind, doctorId: docId || null, toWhom, specialty, reason, urgency })
      return { id, win }
    },
    onSuccess: ({ id, win }) => {
      qc.invalidateQueries({ queryKey: ['referrals'] })
      qc.invalidateQueries({ queryKey: ['patient-referrals', patientId] })
      const url = `/referral/${id}`
      if (win) win.location.href = url
      else window.location.href = url
      onClose()
    },
    onError: (_e, win) => { win?.close() },
  })

  function onSubmit(e: FormEvent) {
    e.preventDefault()
    // Open the tab now, while the click still counts, so the browser doesn't block it.
    const win = window.open('', '_blank')
    save.mutate(win)
  }

  return (
    <Modal title={t(kind === 'consultation' ? 'referral.newConsultation' : 'referral.newReferral')} onClose={onClose}>
      <form className="dialog-form" onSubmit={onSubmit}>
        <div className="field-row">
          <label className="field"><span>{t(kind === 'consultation' ? 'referral.consultWho' : 'referral.referTo')}</span>
            <input value={toWhom} onChange={(e) => setToWhom(e.target.value)} maxLength={200} autoFocus /></label>
          <label className="field"><span>{t('referral.specialty')}</span>
            <input value={specialty} onChange={(e) => setSpecialty(e.target.value)} maxLength={100} /></label>
        </div>
        <label className="field"><span>{t('referral.reason')}</span>
          <textarea rows={3} value={reason} onChange={(e) => setReason(e.target.value)} maxLength={1000} /></label>
        <div className="field-row">
          <label className="field"><span>{t(kind === 'consultation' ? 'referral.askingDoctor' : 'referral.referringDoctor')}</span>
            <select value={docId} onChange={(e) => setDoctorId(e.target.value)}>
              <option value="">—</option>
              {doctors.data?.map((d) => <option key={d.user_id} value={d.user_id}>{d.display_name}</option>)}
            </select></label>
          <div className="field"><span>{t('referral.urgency')}</span>
            <div className="segmented">
              {URGENCIES.map((u) => (
                <button key={u} type="button" className={urgency === u ? 'is-active' : ''} aria-pressed={urgency === u} onClick={() => setUrgency(u)}>
                  {t(`referral.urgency.${u}`)}
                </button>
              ))}
            </div>
          </div>
        </div>
        {save.isError && <ErrorNote error={save.error} />}
        <div className="dialog-actions">
          <button type="submit" className="btn btn-primary" disabled={save.isPending}>{save.isPending ? t('common.saving') : t('referral.saveAndPrint')}</button>
          <button type="button" className="btn" onClick={onClose}>{t('common.cancel')}</button>
        </div>
      </form>
    </Modal>
  )
}
