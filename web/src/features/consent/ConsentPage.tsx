import { useMemo, useState } from 'react'
import { useParams } from 'react-router'
import { useQuery } from '@tanstack/react-query'
import { useI18n } from '../../i18n'
import { closeOrBack } from '../../lib/closeTab'
import { ErrorNote } from '../../components/ErrorNote'
import { ToothMark } from '../../components/ToothMark'
import { useClinicLogo } from '../../lib/useClinicLogo'
import { ageFrom } from '../../lib/phone'
import { useMember } from '../auth/AuthProvider'
import { getClinicDoctors } from '../appointments/api'
import { getConsentData } from './api'

const DOTS = '................................................................'

/**
 * Informed consent for dental treatment, on one A4 sheet. The wording is the
 * clinic's own paper form; what the system knows is filled in, the rest is
 * left as dotted lines to write by hand.
 */
export function ConsentPage() {
  const { patientId = '' } = useParams()
  const { t } = useI18n()
  const { clinicId, userId, role, clinicName: memberClinic } = useMember()
  const logo = useClinicLogo(clinicId)
  const q = useQuery({ queryKey: ['consent', patientId], queryFn: () => getConsentData(patientId) })
  const doctors = useQuery({ queryKey: ['clinic-doctors', clinicId], queryFn: () => getClinicDoctors(clinicId) })

  const [picked, setPicked] = useState<string[]>([])
  const [doctorId, setDoctorId] = useState<string | null>(null)
  const [diagnosis, setDiagnosis] = useState('')
  const [alternatives, setAlternatives] = useState('')
  const [risks, setRisks] = useState('')
  const [procedureText, setProcedureText] = useState<string | null>(null)
  const [toothText, setToothText] = useState<string | null>(null)
  const [now] = useState(() => new Date())

  const data = q.data
  const chosen = useMemo(() => (data?.items ?? []).filter((i) => picked.includes(i.id)), [data, picked])
  const autoProcedure = chosen.map((i) => i.description).filter(Boolean).join('، ')
  const autoTooth = chosen.map((i) => i.tooth).filter(Boolean).join('، ')
  const defaultDoctor = (role === 'doctor' || role === 'owner') && doctors.data?.some((d) => d.user_id === userId)
    ? userId : data?.patient.primary_doctor_id ?? null
  const docId = doctorId ?? defaultDoctor
  const doctorName = doctors.data?.find((d) => d.user_id === docId)?.display_name ?? ''

  if (q.isPending) return <p className="splash">{t('common.loading')}</p>
  if (q.isError) return <div className="receipt-page"><ErrorNote error={q.error} /></div>
  if (!data) return <p className="splash">{t('consent.notFound')}</p>

  const { patient, clinicName, items } = data
  const age = ageFrom(patient.date_of_birth)
  const dob = patient.date_of_birth ? new Intl.DateTimeFormat('ar-EG-u-nu-latn', { dateStyle: 'medium' }).format(new Date(`${patient.date_of_birth}T12:00:00`)) : ''
  const when = new Intl.DateTimeFormat('ar-EG-u-nu-latn', { dateStyle: 'medium', timeStyle: 'short' }).format(now)
  const procedure = procedureText ?? autoProcedure
  const tooth = toothText ?? autoTooth
  const val = (v: string) => (v.trim() ? <span className="cf-val">{v}</span> : <span className="cf-dots">{DOTS}</span>)

  return (
    <div className="receipt-page consent-page">
      <aside className="consent-editor no-print tw">
        <h1 className="text-[18px] font-extrabold text-slate-900">{t('consent.title')}</h1>
        <p className="text-[13px] font-semibold text-slate-500">{t('consent.lead')}</p>

        {items.length > 0 && (
          <div>
            <span className="cf-label">{t('consent.pickProcedure')}</span>
            <div className="flex flex-wrap gap-2">
              {items.map((i) => {
                const on = picked.includes(i.id)
                return (
                  <button key={i.id} type="button" onClick={() => { setProcedureText(null); setToothText(null); setPicked((p) => on ? p.filter((x) => x !== i.id) : [...p, i.id]) }}
                    className={`rounded-[10px] border px-3 py-2 text-start text-[13px] font-bold ${on ? 'border-[#d3cff8] bg-teal-50 text-teal-700' : 'border-slate-200 bg-white text-slate-900 hover:bg-slate-50'}`}>
                    {i.description}{i.tooth ? ` · ${t('plan.tooth', { n: i.tooth })}` : ''}
                    <span className="block text-[11.5px] font-semibold text-slate-400">{i.plan}</span>
                  </button>
                )
              })}
            </div>
          </div>
        )}

        <div className="grid gap-3 sm:grid-cols-2">
          <label><span className="cf-label">{t('consent.procedure')}</span>
            <input className="h-10 w-full rounded-[10px] border border-slate-200 bg-white px-3 text-[13.5px] font-semibold text-slate-900 placeholder:font-medium placeholder:text-slate-400 focus:border-teal-600 focus:outline-none" value={procedure} onChange={(e) => setProcedureText(e.target.value)} placeholder={t('consent.handwrite')} /></label>
          <label><span className="cf-label">{t('consent.tooth')}</span>
            <input className="h-10 w-full rounded-[10px] border border-slate-200 bg-white px-3 text-[13.5px] font-semibold text-slate-900 placeholder:font-medium placeholder:text-slate-400 focus:border-teal-600 focus:outline-none" value={tooth} onChange={(e) => setToothText(e.target.value)} placeholder={t('consent.handwrite')} /></label>
          <label><span className="cf-label">{t('doc.doctor')}</span>
            <select className="h-10 w-full rounded-[10px] border border-slate-200 bg-white px-3 text-[13.5px] font-semibold text-slate-900 placeholder:font-medium placeholder:text-slate-400 focus:border-teal-600 focus:outline-none" value={docId ?? ''} onChange={(e) => setDoctorId(e.target.value)}>
              <option value="">{t('consent.handwrite')}</option>
              {doctors.data?.map((d) => <option key={d.user_id} value={d.user_id}>{d.display_name}</option>)}
            </select></label>
          <label><span className="cf-label">{t('consent.diagnosis')}</span>
            <input className="h-10 w-full rounded-[10px] border border-slate-200 bg-white px-3 text-[13.5px] font-semibold text-slate-900 placeholder:font-medium placeholder:text-slate-400 focus:border-teal-600 focus:outline-none" value={diagnosis} onChange={(e) => setDiagnosis(e.target.value)} placeholder={t('consent.handwrite')} /></label>
          <label><span className="cf-label">{t('consent.alternatives')}</span>
            <input className="h-10 w-full rounded-[10px] border border-slate-200 bg-white px-3 text-[13.5px] font-semibold text-slate-900 placeholder:font-medium placeholder:text-slate-400 focus:border-teal-600 focus:outline-none" value={alternatives} onChange={(e) => setAlternatives(e.target.value)} placeholder={t('consent.handwrite')} /></label>
          <label><span className="cf-label">{t('consent.risks')}</span>
            <input className="h-10 w-full rounded-[10px] border border-slate-200 bg-white px-3 text-[13.5px] font-semibold text-slate-900 placeholder:font-medium placeholder:text-slate-400 focus:border-teal-600 focus:outline-none" value={risks} onChange={(e) => setRisks(e.target.value)} placeholder={t('consent.handwrite')} /></label>
        </div>

        <div className="flex gap-2.5">
          <button type="button" className="h-11 flex-1 rounded-[10px] bg-teal-700 text-[14px] font-bold text-white hover:bg-teal-800" onClick={() => window.print()}>{t('receipt.print')}</button>
          <button type="button" className="h-11 rounded-[10px] border border-slate-200 bg-white px-5 text-[14px] font-bold text-slate-900 hover:bg-slate-50" onClick={closeOrBack}>{t('common.close')}</button>
        </div>
      </aside>

      <article className="consent-sheet" dir="rtl" lang="ar">
        <header className="cf-head">
          {logo.data ? <img src={logo.data} alt="" className="cf-logo" /> : <ToothMark className="cf-logo" />}
          <div>
            <div className="cf-clinic">{clinicName || memberClinic}</div>
            <div className="cf-sub">نموذج الموافقة المستنيرة – عيادة الأسنان</div>
          </div>
        </header>
        <h2 className="cf-title">موافقة مستنيرة عامة لعلاج الأسنان</h2>

        <h3 className="cf-sec">بيانات المريض</h3>
        <table className="cf-table">
          <tbody>
            <tr><th>اسم المريض</th><td>{val(patient.full_name)}</td></tr>
            <tr><th>رقم الملف الطبي</th><td>{val('')}</td></tr>
            <tr><th>تاريخ الميلاد/السن</th><td>{val([dob, age !== null ? `${age} سنة` : ''].filter(Boolean).join(' · '))}</td></tr>
            <tr><th>رقم الهاتف</th><td>{patient.phone ? <span className="cf-val" dir="ltr">{patient.phone}</span> : val('')}</td></tr>
            <tr><th>التاريخ والوقت</th><td>{val(when)}</td></tr>
          </tbody>
        </table>

        <h3 className="cf-sec">تفاصيل الإجراء</h3>
        <table className="cf-table">
          <tbody>
            <tr><th>التشخيص</th><td>{val(diagnosis)}</td></tr>
            <tr><th>الإجراء المقترح</th><td>{val(procedure)}</td></tr>
            <tr><th>السن/المنطقة</th><td>{val(tooth)}</td></tr>
            <tr><th>اسم الطبيب المعالج</th><td>{val(doctorName)}</td></tr>
            <tr className="cf-tall"><th>البدائل التي تمت مناقشتها</th><td>{val(alternatives)}</td></tr>
            <tr className="cf-tall"><th>المخاطر الخاصة بالحالة</th><td>{val(risks)}</td></tr>
          </tbody>
        </table>

        <h3 className="cf-sec">إقرار الطبيب</h3>
        <p className="cf-text">أقر بأنني شرحت للمريض التشخيص، وطبيعة الإجراء وخطواته، والفوائد المتوقعة، والمخاطر والمضاعفات المحتملة ذات الصلة بحالته، والبدائل المتاحة بما فيها عدم العلاج وما قد يترتب عليه، وأجبت عن أسئلته بلغة واضحة.</p>

        <h3 className="cf-sec">إقرار المريض</h3>
        <p className="cf-text">أقر بأن المعلومات السابقة شُرحت لي بطريقة أفهمها، وأتيحت لي فرصة طرح الأسئلة، وأفهم أن النتائج قد تختلف من شخص لآخر ولا يوجد ضمان لنتيجة محددة. أوافق طوعًا على الإجراء الموضح أعلاه، وأعلم أن لي حق رفض العلاج أو سحب موافقتي قبل الإجراء، مع فهم العواقب الطبية التي شرحها الطبيب.</p>

        <table className="cf-sign">
          <thead><tr><th>توقيع المريض</th><th>توقيع الطبيب</th><th>الشاهد/المترجم عند الحاجة</th></tr></thead>
          <tbody>
            <tr>
              <td><p>الاسم: {patient.full_name}</p><p>التوقيع: ..........................</p><p>التاريخ: ..........................</p></td>
              <td><p>الاسم: {doctorName || '..........................'}</p><p>التوقيع: ..........................</p><p>التاريخ: ..........................</p></td>
              <td><p>الاسم: ..........................</p><p>الصفة: ..........................</p><p>التوقيع: ..........................</p></td>
            </tr>
          </tbody>
        </table>
      </article>
    </div>
  )
}
