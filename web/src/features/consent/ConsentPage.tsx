import { useState } from 'react'
import { useNavigate, useParams } from 'react-router'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useI18n } from '../../i18n'
import { closeOrBack } from '../../lib/closeTab'
import { ErrorNote } from '../../components/ErrorNote'
import { ToothMark } from '../../components/ToothMark'
import { useClinicLogo } from '../../lib/useClinicLogo'
import { ageFrom } from '../../lib/phone'
import { useMember } from '../auth/AuthProvider'
import { getClinicDoctors } from '../appointments/api'
import { CONSENT_ITEMS, getConsentData, getSavedConsent, saveConsent, type ConsentFields, type ConsentLang } from './api'

const DOTS = '................................................................'

/** The sheet's own words, in the two languages it prints in. */
const TEXT = {
  ar: {
    title: 'نموذج الموافقة المستنيرة',
    patientSec: 'بيانات المريض', name: 'اسم المريض', file: 'رقم الملف الطبي', dob: 'تاريخ الميلاد/السن', phone: 'رقم الهاتف', when: 'التاريخ والوقت', years: 'سنة',
    procSec: 'تفاصيل الإجراء', diagnosis: 'التشخيص', procedure: 'الإجراء المقترح', tooth: 'السن/المنطقة', doctor: 'اسم الطبيب المعالج',
    alternatives: 'البدائل التي تمت مناقشتها', risks: 'المخاطر الخاصة بالحالة',
    includesSec: 'أوافق أيضًا على', procedureHint: 'يكتبه الطبيب',
    items: {
      anesthesia: 'التخدير الموضعي (البنج)، مع العلم بإمكانية حدوث تنميل مؤقت',
      xray: 'الأشعة السينية اللازمة للتشخيص والمتابعة',
      photos: 'التصوير الفوتوغرافي للحالة لحفظه في الملف الطبي',
      photos_teaching: 'استخدام صور الحالة لأغراض تعليمية أو علمية دون ذكر اسمي',
    },
    doctorSec: 'إقرار الطبيب',
    doctorText: 'أقر بأنني شرحت للمريض التشخيص، وطبيعة الإجراء وخطواته، والفوائد المتوقعة، والمخاطر والمضاعفات المحتملة ذات الصلة بحالته، والبدائل المتاحة بما فيها عدم العلاج وما قد يترتب عليه، وأجبت عن أسئلته بلغة واضحة.',
    patientSecSign: 'إقرار المريض',
    patientText: 'أقر بأن المعلومات السابقة شُرحت لي بطريقة أفهمها، وأتيحت لي فرصة طرح الأسئلة، وأفهم أن النتائج قد تختلف من شخص لآخر ولا يوجد ضمان لنتيجة محددة. أوافق طوعًا على الإجراء الموضح أعلاه، وأعلم أن لي حق رفض العلاج أو سحب موافقتي قبل الإجراء، مع فهم العواقب الطبية التي شرحها الطبيب.',
    signPatient: 'توقيع المريض', signDoctor: 'توقيع الطبيب', signWitness: 'الشاهد/المترجم عند الحاجة',
    lName: 'الاسم', lSign: 'التوقيع', lDate: 'التاريخ', lRole: 'الصفة',
  },
  en: {
    title: 'Informed Consent Form',
    patientSec: 'Patient details', name: 'Patient name', file: 'Medical file no.', dob: 'Date of birth / age', phone: 'Phone', when: 'Date and time', years: 'years',
    procSec: 'Procedure details', diagnosis: 'Diagnosis', procedure: 'Proposed procedure', tooth: 'Tooth / area', doctor: 'Treating dentist',
    alternatives: 'Alternatives discussed', risks: 'Risks specific to this case',
    includesSec: 'I also consent to', procedureHint: 'Written by the dentist',
    items: {
      anesthesia: 'Local anaesthesia, understanding that temporary numbness may occur',
      xray: 'X-rays needed for diagnosis and follow-up',
      photos: 'Clinical photographs kept in my medical record',
      photos_teaching: 'Use of my clinical photographs for teaching or research, without my name',
    },
    doctorSec: "Dentist's declaration",
    doctorText: 'I confirm that I have explained to the patient the diagnosis, the nature and steps of the procedure, the expected benefits, the possible risks and complications relevant to their case, and the available alternatives, including no treatment and its consequences, and that I have answered their questions in clear language.',
    patientSecSign: "Patient's declaration",
    patientText: 'I confirm that the above has been explained to me in a way I understand and that I have had the chance to ask questions. I understand that results vary from person to person and that no specific result is guaranteed. I freely consent to the procedure described above, and I know that I may refuse treatment or withdraw my consent before the procedure, understanding the medical consequences the dentist has explained.',
    signPatient: 'Patient signature', signDoctor: 'Dentist signature', signWitness: 'Witness / interpreter if needed',
    lName: 'Name', lSign: 'Signature', lDate: 'Date', lRole: 'Capacity',
  },
} as const

const EMPTY: ConsentFields = { doctor_id: null, lang: 'ar', includes: [], diagnosis: '', procedure: '', tooth_area: '', alternatives: '', risks: '' }

/**
 * Informed consent, kept in the system. The sheet on screen is the sheet that
 * prints: fill it here (or leave a line for the pen), save it to the patient's
 * file, and open it again later exactly as it was.
 *   /consent/:patientId       a new form for the patient
 *   /consent/view/:consentId  a saved one
 */
export function ConsentPage() {
  const { patientId = '', consentId } = useParams()
  const { t } = useI18n()
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const { clinicId, userId, role, clinicName: memberClinic } = useMember()
  const logo = useClinicLogo(clinicId)
  const q = useQuery({
    queryKey: ['consent', consentId ?? `new:${patientId}`],
    queryFn: () => (consentId ? getSavedConsent(consentId) : getConsentData(patientId)),
  })
  const doctors = useQuery({ queryKey: ['clinic-doctors', clinicId], queryFn: () => getClinicDoctors(clinicId) })

  const [f, setF] = useState<ConsentFields>(EMPTY)
  const [dirty, setDirty] = useState(false)
  const [loadedFor, setLoadedFor] = useState<string | null>(null)
  const key = consentId ?? `new:${patientId}`
  if (q.data && doctors.isFetched && loadedFor !== key) {
    setLoadedFor(key)
    const c = q.data.consent
    const meAsDoctor = (role === 'doctor' || role === 'owner') && doctors.data?.some((d) => d.user_id === userId) ? userId : null
    setF(c ? {
      doctor_id: c.doctor_id, lang: c.lang, includes: c.includes, diagnosis: c.diagnosis ?? '', procedure: c.procedure ?? '',
      tooth_area: c.tooth_area ?? '', alternatives: c.alternatives ?? '', risks: c.risks ?? '',
    } : { ...EMPTY, doctor_id: meAsDoctor ?? q.data.patient.primary_doctor_id ?? null })
    setDirty(false)
  }
  const set = <K extends keyof ConsentFields>(k: K, v: ConsentFields[K]) => { setF((x) => ({ ...x, [k]: v })); setDirty(true) }

  const save = useMutation({
    mutationFn: () => saveConsent(clinicId, q.data!.patient.id, f, consentId),
    onSuccess: (id) => {
      setDirty(false)
      queryClient.invalidateQueries({ queryKey: ['patient-consents', q.data!.patient.id] })
      if (!consentId) navigate(`/consent/view/${id}`, { replace: true })
      else queryClient.invalidateQueries({ queryKey: ['consent', consentId] })
    },
  })
  const print = async () => {
    if (!consentId || dirty) {
      try { await save.mutateAsync() } catch { return }
    }
    setTimeout(() => window.print(), 300)
  }

  if (q.isPending) return <p className="splash">{t('common.loading')}</p>
  if (q.isError) return <div className="receipt-page"><ErrorNote error={q.error} /></div>
  if (!q.data) return <p className="splash">{t('consent.notFound')}</p>

  const { patient, clinic, consent } = q.data
  const L = TEXT[f.lang]
  const locale = f.lang === 'ar' ? 'ar-EG-u-nu-latn' : 'en-GB'
  const age = ageFrom(patient.date_of_birth)
  const dob = patient.date_of_birth ? new Intl.DateTimeFormat(locale, { dateStyle: 'medium' }).format(new Date(`${patient.date_of_birth}T12:00:00`)) : ''
  const when = new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' }).format(consent ? new Date(consent.created_at) : new Date())
  const doctorName = doctors.data?.find((d) => d.user_id === f.doctor_id)?.display_name ?? ''
  const shown = (v: string) => (v.trim() ? <span className="cf-val">{v}</span> : <span className="cf-dots">{DOTS}</span>)

  /** A cell you type into on screen; on paper it is the text, or dots for the pen. */
  const field = (k: 'diagnosis' | 'procedure' | 'tooth_area' | 'alternatives' | 'risks', multi = false, hint?: string) => (
    <>
      {multi
        ? <textarea className="cf-input no-print" rows={2} value={f[k] ?? ''} placeholder={hint} onChange={(e) => set(k, e.target.value)} />
        : <input className="cf-input no-print" value={f[k] ?? ''} placeholder={hint} onChange={(e) => set(k, e.target.value)} />}
      <span className="print-only">{shown(f[k] ?? '')}</span>
    </>
  )

  return (
    <div className="receipt-page consent-page">
      <div className="consent-tools no-print">
        <div className="segmented" role="tablist">
          {(['ar', 'en'] as ConsentLang[]).map((l) => (
            <button key={l} type="button" role="tab" aria-selected={f.lang === l} className={f.lang === l ? 'is-active' : ''}
              onClick={() => set('lang', l)}>{l === 'ar' ? 'عربي' : 'English'}</button>
          ))}
        </div>
        {consent && <span className="muted small">{t('consent.savedOn', { date: when })}</span>}
      </div>

      <article className="consent-sheet" dir={f.lang === 'ar' ? 'rtl' : 'ltr'} lang={f.lang}>
        <header className="cf-head">
          {logo.data ? <img src={logo.data} alt="" className="cf-logo" /> : <ToothMark className="cf-logo" />}
          <div>
            <div className="cf-clinic">{clinic.name || memberClinic}</div>
            <div className="cf-sub">{L.title}</div>
            {(clinic.address || clinic.phone) && (
              <div className="cf-code">{clinic.address}{clinic.address && clinic.phone ? ' · ' : ''}{clinic.phone && <span dir="ltr">{clinic.phone}</span>}</div>
            )}
          </div>
        </header>

        <h3 className="cf-sec">{L.patientSec}</h3>
        <table className="cf-table">
          <tbody>
            <tr><th>{L.name}</th><td>{shown(patient.full_name)}</td></tr>
            <tr><th>{L.file}</th><td>{shown(patient.id.replace(/-/g, '').slice(0, 6).toUpperCase())}</td></tr>
            <tr><th>{L.dob}</th><td>{shown([dob, age !== null ? `${age} ${L.years}` : ''].filter(Boolean).join(' · '))}</td></tr>
            <tr><th>{L.phone}</th><td>{patient.phone ? <span className="cf-val" dir="ltr">{patient.phone}</span> : shown('')}</td></tr>
            <tr><th>{L.when}</th><td>{shown(when)}</td></tr>
          </tbody>
        </table>

        <h3 className="cf-sec">{L.procSec}</h3>
        <table className="cf-table">
          <tbody>
            <tr><th>{L.diagnosis}</th><td>{field('diagnosis')}</td></tr>
            <tr><th>{L.procedure}</th><td>{field('procedure', false, L.procedureHint)}</td></tr>
            <tr><th>{L.tooth}</th><td>{field('tooth_area')}</td></tr>
            <tr><th>{L.doctor}</th><td>
              <select className="cf-input no-print" value={f.doctor_id ?? ''} onChange={(e) => set('doctor_id', e.target.value || null)}>
                <option value="">—</option>
                {doctors.data?.map((d) => <option key={d.user_id} value={d.user_id}>{d.display_name}</option>)}
              </select>
              <span className="print-only">{shown(doctorName)}</span>
            </td></tr>
            <tr className="cf-tall"><th>{L.alternatives}</th><td>{field('alternatives', true)}</td></tr>
            <tr className="cf-tall"><th>{L.risks}</th><td>{field('risks', true)}</td></tr>
          </tbody>
        </table>

        <h3 className="cf-sec">{L.includesSec}</h3>
        <ul className="cf-checks">
          {CONSENT_ITEMS.map((k) => {
            const on = f.includes.includes(k)
            return (
              <li key={k}>
                <label>
                  <input type="checkbox" className="no-print" checked={on}
                    onChange={() => set('includes', on ? f.includes.filter((x) => x !== k) : [...f.includes, k])} />
                  <span className="print-only cf-tick">{on ? '☑' : '☐'}</span>
                  <span>{L.items[k]}</span>
                </label>
              </li>
            )
          })}
        </ul>

        <h3 className="cf-sec">{L.doctorSec}</h3>
        <p className="cf-text">{L.doctorText}</p>

        <h3 className="cf-sec">{L.patientSecSign}</h3>
        <p className="cf-text">{L.patientText}</p>

        <table className="cf-sign">
          <thead><tr><th>{L.signPatient}</th><th>{L.signDoctor}</th><th>{L.signWitness}</th></tr></thead>
          <tbody>
            <tr>
              <td><p>{L.lName}: {patient.full_name}</p><p>{L.lSign}: ..........................</p><p>{L.lDate}: ..........................</p></td>
              <td><p>{L.lName}: {doctorName || '..........................'}</p><p>{L.lSign}: ..........................</p><p>{L.lDate}: ..........................</p></td>
              <td><p>{L.lName}: ..........................</p><p>{L.lRole}: ..........................</p><p>{L.lSign}: ..........................</p></td>
            </tr>
          </tbody>
        </table>
      </article>
      {save.isError && <div className="no-print"><ErrorNote error={save.error} /></div>}
      <div className="receipt-actions no-print">
        <button className="btn btn-primary" disabled={save.isPending} onClick={print}>{t('receipt.print')}</button>
        <button className="btn" disabled={save.isPending || (!dirty && !!consentId)} onClick={() => save.mutate()}>
          {save.isPending ? t('common.saving') : !dirty && consentId ? t('consent.saved') : t('common.save')}
        </button>
        <button className="btn" onClick={closeOrBack}>{t('common.close')}</button>
      </div>
    </div>
  )
}
