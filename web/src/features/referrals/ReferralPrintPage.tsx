import { useEffect, useRef, useState, type ReactNode } from 'react'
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
import { getReferral, patientCode, type Urgency } from './api'

const DOTS = '................................................................'
const fmt = (iso: string, o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat('ar-EG-u-nu-latn', o).format(new Date(iso))

function Box({ on, children }: { on?: boolean; children: ReactNode }) {
  return <span className="cf-box"><span className="cf-tick">{on ? '☑' : '☐'}</span> {children}</span>
}

/** The clinic's consultation request (PCS.08-F01) or patient referral (PCS.08-F02), on one A4 sheet. */
export function ReferralPrintPage() {
  const { id = '' } = useParams()
  const { t } = useI18n()
  const { clinicId, clinicName: memberClinic } = useMember()
  const logo = useClinicLogo(clinicId)
  const q = useQuery({ queryKey: ['referral', id], queryFn: () => getReferral(id) })
  const doctors = useQuery({ queryKey: ['clinic-doctors', clinicId], queryFn: () => getClinicDoctors(clinicId) })
  const printed = useRef(false)
  const [ready] = useState(true)
  useEffect(() => {
    if (ready && q.data && doctors.isFetched && !printed.current) { printed.current = true; setTimeout(() => window.print(), 400) }
  }, [ready, q.data, doctors.isFetched])

  if (q.isPending) return <p className="splash">{t('common.loading')}</p>
  if (q.isError) return <div className="receipt-page"><ErrorNote error={q.error} /></div>
  if (!q.data) return <p className="splash">{t('consent.notFound')}</p>

  const { referral: r, patient, clinicName, clinicAddress, clinicPhone } = q.data
  const consult = r.kind === 'consultation'
  const age = ageFrom(patient.date_of_birth)
  const doctorName = doctors.data?.find((d) => d.user_id === r.doctor_id)?.display_name ?? ''
  const when = fmt(r.requested_at, { dateStyle: 'medium', timeStyle: 'short' })
  const val = (v: string | null | undefined) => (v && v.trim() ? <span className="cf-val">{v}</span> : <span className="cf-dots">{DOTS}</span>)
  const tall = (v: string | null | undefined) => (v && v.trim() ? <span className="cf-val cf-pre">{v}</span> : <span className="cf-dots">{DOTS}</span>)
  const urg = (u: Urgency) => <Box on={r.urgency === u}>{u === 'routine' ? 'روتينية' : u === 'urgent' ? 'عاجلة' : 'طارئة'}</Box>
  const yesNo = <><Box>نعم</Box> <Box>لا</Box></>
  const attachments = <><Box>لا يوجد</Box> <Box>أشعة</Box> <Box>تحاليل</Box> <Box>تقارير أخرى: ..........................</Box></>

  return (
    <div className="receipt-page consent-page">
      <article className="consent-sheet referral-sheet" dir="rtl" lang="ar">
        <header className="cf-head">
          {logo.data ? <img src={logo.data} alt="" className="cf-logo" /> : <ToothMark className="cf-logo" />}
          <div>
            <div className="cf-clinic">{clinicName || memberClinic}</div>
            <div className="cf-sub">{consult ? 'نموذج طلب استشارة طبية' : 'نموذج إحالة مريض'}</div>
            <div className="cf-code">كود النموذج: {consult ? 'PCS.08-F01' : 'PCS.08-F02'} | مرتبط بالسياسة: PCS.08</div>
            <div className="cf-code">العنوان: {clinicAddress || '....................'} | رقم العيادة: <span dir="ltr">{clinicPhone || '..............'}</span></div>
          </div>
        </header>

        <h3 className="cf-sec">بيانات المريض</h3>
        <table className="cf-table">
          <tbody>
            <tr><th>كود المريض / رقم الملف</th><td><span className="cf-val" dir="ltr">{patientCode(patient.id)}</span></td></tr>
            <tr><th>اسم المريض</th><td>{val(patient.full_name)}</td></tr>
            <tr><th>العمر</th><td>{val(age !== null ? `${age} سنة` : '')}</td></tr>
            <tr><th>{consult ? 'تاريخ ووقت طلب الاستشارة' : 'تاريخ ووقت الإحالة'}</th><td>{val(when)}</td></tr>
          </tbody>
        </table>

        {consult ? (
          <>
            <h3 className="cf-sec">بيانات الطبيب طالب الاستشارة</h3>
            <table className="cf-table">
              <tbody>
                <tr><th>اسم الطبيب</th><td>{val(doctorName)}</td></tr>
                <tr><th>التخصص</th><td>{val('')}</td></tr>
                <tr><th>وسيلة التواصل</th><td>{val('')}</td></tr>
              </tbody>
            </table>
            <h3 className="cf-sec">تفاصيل الاستشارة</h3>
            <table className="cf-table">
              <tbody>
                <tr><th>التخصص / الطبيب المطلوب استشارته</th><td>{val([r.to_whom, r.specialty].filter(Boolean).join(' · '))}</td></tr>
                <tr className="cf-tall"><th>سبب طلب الاستشارة</th><td>{tall(r.reason)}</td></tr>
                <tr className="cf-tall"><th>ملخص الحالة والتشخيص المبدئي</th><td>{tall('')}</td></tr>
                <tr className="cf-tall"><th>التاريخ المرضي والأدوية والحساسية ذات الصلة</th><td>{tall(patient.medical_alerts)}</td></tr>
                <tr><th>الفحوصات / الأشعات المرفقة</th><td>{attachments}</td></tr>
                <tr><th>درجة الاستعجال</th><td>{urg('routine')} {urg('urgent')} {urg('emergency')}</td></tr>
                <tr className="cf-tall"><th>الإجراء المطلوب / الأسئلة المطلوب الرد عليها</th><td>{tall('')}</td></tr>
              </tbody>
            </table>
            <h3 className="cf-sec">رد الطبيب المستشار</h3>
            <table className="cf-table">
              <tbody>
                <tr><th>اسم الطبيب المستشار وتخصصه</th><td>{val('')}</td></tr>
                <tr><th>تاريخ ووقت الرد</th><td>{val('')}</td></tr>
                <tr className="cf-taller"><th>نتيجة الاستشارة والتوصيات</th><td>{tall('')}</td></tr>
                <tr><th>هل يلزم إجراء إضافي أو متابعة؟</th><td><Box>لا</Box> <Box>نعم، يرجى التوضيح: ..........................</Box></td></tr>
                <tr><th>توقيع الطبيب المستشار</th><td>{val('')}</td></tr>
              </tbody>
            </table>
            <h3 className="cf-sec">قرار الطبيب المعالج والمتابعة</h3>
            <table className="cf-table">
              <tbody>
                <tr className="cf-tall"><th>الإجراء الذي تم اتخاذه بناءً على الاستشارة</th><td>{tall('')}</td></tr>
                <tr><th>تم إبلاغ المريض / من ينوب عنه</th><td>{yesNo} &nbsp; التاريخ: ..........................</td></tr>
                <tr><th>موعد / خطة المتابعة</th><td>{val('')}</td></tr>
                <tr><th>اسم وتوقيع الطبيب المعالج</th><td>{val(doctorName ? `${doctorName}   ..........................` : '')}</td></tr>
              </tbody>
            </table>
            <p className="cf-note">ملاحظة: يُرفق بالنموذج ما يلزم من تقارير أو أشعات، ويُحفظ في الملف الطبي للمريض مع توثيق جميع الاتصالات والردود.</p>
          </>
        ) : (
          <>
            <h3 className="cf-sec">بيانات الطبيب والجهة المحال إليها</h3>
            <table className="cf-table">
              <tbody>
                <tr><th>اسم الطبيب / الجهة المحال إليها</th><td>{val(r.to_whom)}</td></tr>
                <tr><th>التخصص</th><td>{val(r.specialty)}</td></tr>
                <tr><th>العنوان / وسيلة التواصل</th><td>{val('')}</td></tr>
              </tbody>
            </table>
            <h3 className="cf-sec">البيانات الطبية وسبب الإحالة</h3>
            <table className="cf-table">
              <tbody>
                <tr><th>اسم الطبيب المُحيل</th><td>{val(doctorName)}</td></tr>
                <tr className="cf-tall"><th>التشخيص / ملخص الحالة</th><td>{tall('')}</td></tr>
                <tr className="cf-tall"><th>سبب الإحالة</th><td>{tall(r.reason)}</td></tr>
                <tr className="cf-tall"><th>التاريخ المرضي والأدوية والحساسية ذات الصلة</th><td>{tall(patient.medical_alerts)}</td></tr>
                <tr><th>الفحوصات والأشعات المرفقة</th><td>{attachments}</td></tr>
                <tr><th>درجة الاستعجال</th><td>{urg('routine')} {urg('urgent')} {urg('emergency')}</td></tr>
                <tr className="cf-tall"><th>الخدمة / التقييم المطلوب</th><td>{tall('')}</td></tr>
                <tr className="cf-tall"><th>تعليمات خاصة للمريض</th><td>{tall('')}</td></tr>
              </tbody>
            </table>
            <h3 className="cf-sec">تأكيد إبلاغ المريض</h3>
            <table className="cf-table">
              <tbody>
                <tr><th>تم شرح سبب الإحالة للمريض</th><td>{yesNo}</td></tr>
                <tr><th>تم توضيح الجهة ودرجة الاستعجال</th><td>{yesNo}</td></tr>
                <tr><th>تم تسليم المريض نسخة الإحالة</th><td>{yesNo}</td></tr>
                <tr><th>اسم وتوقيع الطبيب المُحيل</th><td>{val(doctorName ? `${doctorName}   ..........................` : '')}</td></tr>
                <tr><th>تاريخ ووقت التسليم</th><td>{val('')}</td></tr>
              </tbody>
            </table>
            <h3 className="cf-sec">متابعة الإحالة (يُستكمل بعد التواصل / عودة المريض)</h3>
            <table className="cf-table">
              <tbody>
                <tr><th>هل تمت الإحالة؟</th><td><Box>نعم</Box> <Box>لا</Box> <Box>لم يتم التأكد</Box></td></tr>
                <tr><th>تاريخ الإحالة / الزيارة</th><td>{val('')}</td></tr>
                <tr className="cf-tall"><th>نتيجة التقييم لدى الجهة المحال إليها</th><td>{tall('')}</td></tr>
                <tr className="cf-tall"><th>التوصيات / الخطة العلاجية بعد الإحالة</th><td>{tall('')}</td></tr>
                <tr><th>الإجراء المتخذ بالعيادة</th><td>{val('')}</td></tr>
                <tr><th>اسم وتوقيع من قام بالمتابعة</th><td>{val('')}</td></tr>
                <tr><th>تاريخ المتابعة</th><td>{val('')}</td></tr>
              </tbody>
            </table>
            <p className="cf-note">في الحالات الطارئة: يتم التواصل المباشر مع الجهة المناسبة وتوجيه المريض فوراً وفق حالته، مع توثيق وقت التواصل والإجراء المتخذ.</p>
          </>
        )}
      </article>
      <div className="receipt-actions no-print">
        <button className="btn btn-primary" onClick={() => window.print()}>{t('receipt.print')}</button>
        <button className="btn" onClick={closeOrBack}>{t('common.close')}</button>
      </div>
    </div>
  )
}
