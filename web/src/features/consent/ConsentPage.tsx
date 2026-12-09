import { useEffect, useRef, useState } from 'react'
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
 * clinic's own paper form: the patient's details and doctor are filled in,
 * the treatment part is left as dotted lines to write by hand.
 */
export function ConsentPage() {
  const { patientId = '' } = useParams()
  const { t } = useI18n()
  const { clinicId, userId, role, clinicName: memberClinic } = useMember()
  const logo = useClinicLogo(clinicId)
  const q = useQuery({ queryKey: ['consent', patientId], queryFn: () => getConsentData(patientId) })
  const doctors = useQuery({ queryKey: ['clinic-doctors', clinicId], queryFn: () => getClinicDoctors(clinicId) })

  const [now] = useState(() => new Date())
  const printed = useRef(false)
  useEffect(() => {
    if (q.data && doctors.isFetched && !printed.current) { printed.current = true; setTimeout(() => window.print(), 400) }
  }, [q.data, doctors.isFetched])

  const data = q.data
  const defaultDoctor = (role === 'doctor' || role === 'owner') && doctors.data?.some((d) => d.user_id === userId)
    ? userId : data?.patient.primary_doctor_id ?? null
  const docId = defaultDoctor
  const doctorName = doctors.data?.find((d) => d.user_id === docId)?.display_name ?? ''

  if (q.isPending) return <p className="splash">{t('common.loading')}</p>
  if (q.isError) return <div className="receipt-page"><ErrorNote error={q.error} /></div>
  if (!data) return <p className="splash">{t('consent.notFound')}</p>

  const { patient, clinicName } = data
  const age = ageFrom(patient.date_of_birth)
  const dob = patient.date_of_birth ? new Intl.DateTimeFormat('ar-EG-u-nu-latn', { dateStyle: 'medium' }).format(new Date(`${patient.date_of_birth}T12:00:00`)) : ''
  const when = new Intl.DateTimeFormat('ar-EG-u-nu-latn', { dateStyle: 'medium', timeStyle: 'short' }).format(now)
  const val = (v: string) => (v.trim() ? <span className="cf-val">{v}</span> : <span className="cf-dots">{DOTS}</span>)

  return (
    <div className="receipt-page consent-page">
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
            <tr><th>التشخيص</th><td>{val('')}</td></tr>
            <tr><th>الإجراء المقترح</th><td>{val('')}</td></tr>
            <tr><th>السن/المنطقة</th><td>{val('')}</td></tr>
            <tr><th>اسم الطبيب المعالج</th><td>{val(doctorName)}</td></tr>
            <tr className="cf-tall"><th>البدائل التي تمت مناقشتها</th><td>{val('')}</td></tr>
            <tr className="cf-tall"><th>المخاطر الخاصة بالحالة</th><td>{val('')}</td></tr>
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
      <div className="receipt-actions no-print">
        <button className="btn btn-primary" onClick={() => window.print()}>{t('receipt.print')}</button>
        <button className="btn" onClick={closeOrBack}>{t('common.close')}</button>
      </div>
    </div>
  )
}
