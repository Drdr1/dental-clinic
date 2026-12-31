import { useState } from 'react'
import { Link } from 'react-router'
import { useQuery } from '@tanstack/react-query'
import { useI18n } from '../../i18n'
import { listPatientReferrals, type ReferralKind } from './api'
import { listPatientConsents } from '../consent/api'
import { RequestDialog } from './RequestDialog'

/** The printable quality forms in a patient's file, and the consultations/referrals already made for them. */
export function PatientPrintForms({ patientId, primaryDoctorId }: { patientId: string; primaryDoctorId: string | null }) {
  const { t, date } = useI18n()
  const [asking, setAsking] = useState<ReferralKind | null>(null)
  const past = useQuery({ queryKey: ['patient-referrals', patientId], queryFn: () => listPatientReferrals(patientId) })
  const consents = useQuery({ queryKey: ['patient-consents', patientId], queryFn: () => listPatientConsents(patientId) })

  return (
    <section className="panel panel-wide">
      <div className="panel-head">
        <h2>{t('consent.printForms')}</h2>
      </div>
      <div className="print-forms">
        <Link className="btn" to={`/consent/${patientId}`} target="_blank" rel="noreferrer">{t('consent.title')}</Link>
        <button className="btn" onClick={() => setAsking('consultation')}>{t('referral.newConsultation')}</button>
        <button className="btn" onClick={() => setAsking('referral')}>{t('referral.newReferral')}</button>
      </div>
      {(consents.data?.length ?? 0) > 0 && (
        <ul className="list print-forms-list">
          {consents.data!.map((c) => (
            <li key={c.id}>
              <span>
                <strong>{t('consent.title')}</strong>{c.procedure ? ` · ${c.procedure}` : ''}
                <span className="muted small"> · {date(c.created_at)}{c.lang === 'en' ? ' · English' : ''}</span>
              </span>
              <a className="btn btn-small" href={`/consent/view/${c.id}`} target="_blank" rel="noreferrer">{t('consent.view')}</a>
            </li>
          ))}
        </ul>
      )}
      {(past.data?.length ?? 0) > 0 && (
        <ul className="list print-forms-list">
          {past.data!.map((r) => (
            <li key={r.id}>
              <span>
                <strong>{t(`referral.kind.${r.kind}`)}</strong>{r.to_whom ? ` · ${r.to_whom}` : ''}
                <span className="muted small"> · {date(r.requested_at)}</span>
              </span>
              <span className="row-gap">
                <span className={`badge ${r.status === 'open' ? 'badge-warn' : 'badge-ok'}`}>{t(`referral.status.${r.status}`)}</span>
                <a className="btn btn-small" href={`/referral/${r.id}`} target="_blank" rel="noreferrer">{t('receipt.print')}</a>
              </span>
            </li>
          ))}
        </ul>
      )}
      {asking && <RequestDialog kind={asking} patientId={patientId} primaryDoctorId={primaryDoctorId} onClose={() => setAsking(null)} />}
    </section>
  )
}
