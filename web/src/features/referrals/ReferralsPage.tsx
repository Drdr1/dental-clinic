import { useState, type FormEvent } from 'react'
import { Link } from 'react-router'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useI18n } from '../../i18n'
import { Modal } from '../../components/Modal'
import { ErrorNote } from '../../components/ErrorNote'
import { Skeleton } from '../../components/Skeleton'
import { ToothMark } from '../../components/ToothMark'
import { useClinicLogo } from '../../lib/useClinicLogo'
import { useMember } from '../auth/AuthProvider'
import { listReferrals, patientCode, updateReferral, type RegisterRow } from './api'

const pad = (n: number) => String(n).padStart(2, '0')
const ymd = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
const URG_AR = { routine: 'روتينية', urgent: 'عاجلة', emergency: 'طارئة' } as const

/**
 * The consultations and referrals register (PCS.08-F03): every request made
 * from a patient's file, followed up here until it is closed. Prints with the
 * patient code instead of the name, as the policy asks.
 */
export function ReferralsPage() {
  const { t, date } = useI18n()
  const { clinicId, clinicName } = useMember()
  const logo = useClinicLogo(clinicId)
  const now = new Date()
  const [from, setFrom] = useState(ymd(new Date(now.getFullYear(), now.getMonth(), 1)))
  const [to, setTo] = useState(ymd(now))
  const [show, setShow] = useState<'all' | 'open' | 'closed'>('all')
  const [editing, setEditing] = useState<RegisterRow | null>(null)
  const q = useQuery({ queryKey: ['referrals', clinicId, from, to], queryFn: () => listReferrals(clinicId, from, to) })

  const all = q.data ?? []
  const rows = show === 'all' ? all : all.filter((r) => r.status === show)
  const closed = all.filter((r) => r.status === 'closed').length

  return (
    <section className="page referrals-page">
      <header className="page-head no-print">
        <div>
          <h1>{t('referral.register')}</h1>
          <p className="muted">{t('referral.registerLead')}</p>
        </div>
        <button className="btn btn-primary" onClick={() => window.print()} disabled={!q.data}>{t('referral.printRegister')}</button>
      </header>

      <div className="toolbar no-print">
        <label className="field"><span>{t('referral.from')}</span><input type="date" value={from} max={to} onChange={(e) => e.target.value && setFrom(e.target.value)} /></label>
        <label className="field"><span>{t('referral.to')}</span><input type="date" value={to} min={from} onChange={(e) => e.target.value && setTo(e.target.value)} /></label>
        <div className="segmented">
          {(['all', 'open', 'closed'] as const).map((s) => (
            <button key={s} className={show === s ? 'is-active' : ''} onClick={() => setShow(s)}>
              {t(`referral.show.${s}`)} ({s === 'all' ? all.length : s === 'closed' ? closed : all.length - closed})
            </button>
          ))}
        </div>
      </div>

      {q.isPending && <Skeleton rows={4} variant="table" />}
      {q.isError && <ErrorNote error={q.error} onRetry={() => q.refetch()} />}
      {q.data && rows.length === 0 && <p className="empty no-print">{t('referral.empty')}</p>}

      {rows.length > 0 && (
        <div className="table-wrap no-print">
          <table className="table referrals-table">
            <thead>
              <tr>
                <th>#</th><th>{t('referral.col.date')}</th><th>{t('referral.col.patient')}</th><th>{t('referral.col.kind')}</th>
                <th>{t('referral.col.reason')}</th><th>{t('referral.col.to')}</th><th>{t('referral.urgency')}</th>
                <th>{t('referral.col.replied')}</th><th>{t('referral.col.result')}</th><th>{t('referral.col.action')}</th><th>{t('referral.col.status')}</th><th />
              </tr>
            </thead>
            <tbody>
              {rows.map((r, i) => (
                <tr key={r.id}>
                  <td>{i + 1}</td>
                  <td className="nowrap">{date(r.requested_at)}</td>
                  <td><Link to={`/patients/${r.patient_id}`}>{r.patientName}</Link><div className="muted small" dir="ltr">{patientCode(r.patient_id)}</div></td>
                  <td>{t(`referral.kind.${r.kind}`)}</td>
                  <td>{r.reason ?? '—'}</td>
                  <td>{[r.to_whom, r.specialty].filter(Boolean).join(' · ') || '—'}</td>
                  <td><span className={`badge ${r.urgency === 'routine' ? 'badge-neutral' : 'badge-danger'}`}>{t(`referral.urgency.${r.urgency}`)}</span></td>
                  <td className="nowrap">{r.replied_on ? date(r.replied_on) : '—'}</td>
                  <td>{r.result ?? '—'}</td>
                  <td>{r.action_taken ?? '—'}</td>
                  <td><span className={`badge ${r.status === 'open' ? 'badge-warn' : 'badge-ok'}`}>{t(`referral.status.${r.status}`)}</span></td>
                  <td>
                    <div className="referral-actions">
                      <button className="btn btn-small btn-primary" onClick={() => setEditing(r)}>{t('referral.followUp')}</button>
                      <a className="btn btn-small" href={`/referral/${r.id}`} target="_blank" rel="noreferrer">{t('receipt.print')}</a>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* The printed register (F03): patient codes only. */}
      {q.data && (
        <article className="register-sheet print-only" dir="rtl" lang="ar">
          <header className="cf-head">
            {logo.data ? <img src={logo.data} alt="" className="cf-logo" /> : <ToothMark className="cf-logo" />}
            <div>
              <div className="cf-clinic">{clinicName}</div>
              <div className="cf-sub">سجل متابعة الاستشارات والإحالات</div>
              <div className="cf-code">كود النموذج: PCS.08-F03 | مرتبط بالسياسة: PCS.08 | الفترة: {date(from)} – {date(to)}</div>
            </div>
          </header>
          <p className="cf-text">يُستخدم هذا السجل لتوثيق جميع طلبات الاستشارة والإحالة ومتابعة الردود والإجراءات الناتجة عنها. يُخصص صف مستقل لكل حالة.</p>
          <table className="cf-grid">
            <thead>
              <tr><th>م</th><th>التاريخ</th><th>كود المريض</th><th>نوع الطلب (استشارة/إحالة)</th><th>سبب الطلب / التشخيص</th><th>الطبيب أو الجهة</th>
                <th>درجة الاستعجال</th><th>تاريخ الرد / الزيارة</th><th>النتيجة والتوصيات</th><th>الإجراء والمتابعة</th><th>الحالة (مفتوحة/مغلقة)</th></tr>
            </thead>
            <tbody>
              {rows.map((r, i) => (
                <tr key={r.id}>
                  <td>{i + 1}</td><td>{date(r.requested_at)}</td><td dir="ltr">{patientCode(r.patient_id)}</td>
                  <td>{r.kind === 'consultation' ? 'استشارة' : 'إحالة'}</td><td>{r.reason ?? ''}</td>
                  <td>{[r.to_whom, r.specialty].filter(Boolean).join(' · ')}</td><td>{URG_AR[r.urgency]}</td>
                  <td>{r.replied_on ? date(r.replied_on) : ''}</td><td>{r.result ?? ''}</td><td>{r.action_taken ?? ''}</td>
                  <td>{r.status === 'open' ? 'مفتوحة' : 'مغلقة'}</td>
                </tr>
              ))}
              {Array.from({ length: Math.max(0, 5 - rows.length) }, (_, i) => (
                <tr key={`blank${i}`} className="cf-blank">{Array.from({ length: 11 }, (_, j) => <td key={j}>{j === 0 ? rows.length + i + 1 : ''}</td>)}</tr>
              ))}
            </tbody>
          </table>
          <h3 className="cf-sec">المراجعة الدورية للسجل</h3>
          <table className="cf-table">
            <tbody>
              <tr><th>تاريخ المراجعة</th><td>................................................</td></tr>
              <tr><th>عدد الحالات خلال فترة المراجعة</th><td className="cf-val">{all.length}</td></tr>
              <tr><th>عدد الحالات التي تم إغلاقها</th><td className="cf-val">{closed}</td></tr>
              <tr><th>الحالات التي تحتاج إلى متابعة</th><td className="cf-val">{all.filter((r) => r.status === 'open').map((r) => patientCode(r.patient_id)).join('، ') || '—'}</td></tr>
              <tr><th>الإجراءات التصحيحية / فرص التحسين إن وجدت</th><td>........................................................................................................</td></tr>
              <tr><th>اسم وتوقيع مدير العيادة / المسؤول عن المراجعة</th><td>................................................</td></tr>
            </tbody>
          </table>
          <p className="cf-note">ضوابط حفظ السجل: يُحفظ في مكان آمن مع قصر الاطلاع على المخولين، ويُستخدم كود المريض بدلاً من الاسم الكامل في السجل المجمع حفاظاً على السرية. تُحفظ النماذج التفصيلية داخل الملف الطبي للمريض.</p>
        </article>
      )}

      {editing && <FollowUpDialog row={editing} onClose={() => setEditing(null)} />}
    </section>
  )
}

function FollowUpDialog({ row, onClose }: { row: RegisterRow; onClose: () => void }) {
  const { t } = useI18n()
  const qc = useQueryClient()
  const [repliedOn, setRepliedOn] = useState(row.replied_on ?? '')
  const [result, setResult] = useState(row.result ?? '')
  const [action, setAction] = useState(row.action_taken ?? '')
  const [closed, setClosed] = useState(row.status === 'closed')
  const save = useMutation({
    mutationFn: () => updateReferral(row.id, {
      replied_on: repliedOn || null, result: result.trim() || null, action_taken: action.trim() || null, status: closed ? 'closed' : 'open',
    }),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['referrals'] }); qc.invalidateQueries({ queryKey: ['patient-referrals', row.patient_id] }); onClose() },
  })
  function onSubmit(e: FormEvent) { e.preventDefault(); save.mutate() }
  return (
    <Modal title={`${t(`referral.kind.${row.kind}`)} · ${row.patientName}`} onClose={onClose}>
      <form className="dialog-form" onSubmit={onSubmit}>
        <label className="field"><span>{t('referral.col.replied')}</span><input type="date" value={repliedOn} onChange={(e) => setRepliedOn(e.target.value)} /></label>
        <label className="field"><span>{t('referral.col.result')}</span><textarea rows={3} value={result} onChange={(e) => setResult(e.target.value)} maxLength={1000} /></label>
        <label className="field"><span>{t('referral.col.action')}</span><textarea rows={2} value={action} onChange={(e) => setAction(e.target.value)} maxLength={1000} /></label>
        <label className="check"><input type="checkbox" checked={closed} onChange={(e) => setClosed(e.target.checked)} /> {t('referral.closeCase')}</label>
        {save.isError && <ErrorNote error={save.error} />}
        <div className="dialog-actions">
          <button type="submit" className="btn btn-primary" disabled={save.isPending}>{save.isPending ? t('common.saving') : t('common.save')}</button>
          <button type="button" className="btn" onClick={onClose}>{t('common.cancel')}</button>
        </div>
      </form>
    </Modal>
  )
}
